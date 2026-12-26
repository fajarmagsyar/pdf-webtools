"""How far each running job is, for the progress bar."""

from contextvars import ContextVar

_jobs: dict[str, float] = {}
_current: ContextVar[str] = ContextVar("job", default="")


def begin(job: str) -> None:
    _current.set(job)
    if job:
        _jobs[job] = 0.0


def report(done: float, total: float) -> None:
    job = _current.get()
    if job in _jobs and total:
        _jobs[job] = max(_jobs[job], min(done / total, 1.0))


def finish(job: str) -> None:
    _jobs.pop(job, None)


def read(job: str) -> float | None:
    return _jobs.get(job)
