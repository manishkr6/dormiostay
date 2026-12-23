"""Small helpers shared by the API test suites."""

from typing import Final, TypedDict

from app.core.policies import PRIVACY_VERSION, TERMS_VERSION


class _AcceptedPolicies(TypedDict):
    terms_version: str
    privacy_version: str


# The two fields every signup needs since T-44.
ACCEPTED_POLICIES: Final[_AcceptedPolicies] = {
    "terms_version": TERMS_VERSION,
    "privacy_version": PRIVACY_VERSION,
}
