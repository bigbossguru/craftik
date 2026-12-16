from fastapi import APIRouter, status

from craftik.api.owner import OwnerDep

router = APIRouter(tags=["session"])


@router.get("/session", operation_id="start_session", status_code=status.HTTP_204_NO_CONTENT)
def start_session(owner: OwnerDep) -> None:
    """Issue the owner cookie before the browser sends parallel uploads."""
    del owner
