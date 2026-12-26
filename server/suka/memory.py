"""Keeps people's files off the disk.

LibreOffice and pdf2docx only work with file paths, so files need a folder while a job runs.
That folder is always RAM-backed, and so is every other temporary file of this process,
including the ones the web framework makes for large uploads.
"""

import atexit
import os
import shutil
import tempfile
from pathlib import Path

RAM_TYPES = {"tmpfs", "ramfs"}


def _filesystem(path: Path) -> str:
    """Type of the filesystem that holds path, from the longest matching mount point."""
    best, kind = -1, ""
    for line in Path("/proc/self/mounts").read_text().splitlines():
        _, mount, fstype, *_ = line.split()
        if path.is_relative_to(mount) and len(mount) >= best:
            best, kind = len(mount), fstype
    return kind


def _alive(pid: str) -> bool:
    return pid.isdigit() and Path("/proc", pid).exists()


def use_ram_only() -> Path:
    base = Path(os.environ.get("SUKA_RAM_DIR", "/dev/shm")).resolve()
    if not base.is_dir() or not Path("/proc/self/mounts").exists() or _filesystem(base) not in RAM_TYPES:
        raise RuntimeError(
            f"{base} is not held in memory. Suka PDF never writes files to disk, "
            "so set SUKA_RAM_DIR to a tmpfs folder."
        )
    for old in base.glob("suka-pdf-*"):  # left behind if a server was killed
        if not _alive(old.name.rpartition("-")[2]):
            shutil.rmtree(old, ignore_errors=True)
    folder = base / f"suka-pdf-{os.getpid()}"
    folder.mkdir(mode=0o700, exist_ok=True)
    tempfile.tempdir = os.environ["TMPDIR"] = str(folder)  # TMPDIR is for LibreOffice
    atexit.register(shutil.rmtree, folder, ignore_errors=True)
    return folder
