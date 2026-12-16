from datetime import timedelta

import fakeredis
import pytest

from craftik.jobs.store import JobNotFound, JobStatus, JobStore


@pytest.fixture
def jobs(redis: fakeredis.FakeRedis) -> JobStore:
    return JobStore(redis, timedelta(hours=1))


def test_job_lifecycle(jobs: JobStore) -> None:
    job = jobs.create("owner", "checksum")
    assert job.status is JobStatus.queued
    assert job.progress == 0.0
    jobs.update(job.id, status=JobStatus.running, progress=0.5)
    again = jobs.get(job.id, "owner")
    assert again.status is JobStatus.running
    assert again.progress == 0.5
    assert again.updated_at >= job.updated_at


def test_job_other_owner_not_found(jobs: JobStore) -> None:
    job = jobs.create("owner", "checksum")
    with pytest.raises(JobNotFound):
        jobs.get(job.id, "someone-else")


def test_unknown_job_not_found(jobs: JobStore) -> None:
    with pytest.raises(JobNotFound):
        jobs.get("nope", "owner")
