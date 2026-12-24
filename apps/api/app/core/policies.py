"""Current versions of the policies a person accepts at signup (T-44).

`apps/legal-content.ts` holds the text and the same versions for the clients. Change both together:
a unit test fails if they differ. The `-draft` suffix marks text that is pending legal review.
"""

from typing import Final

TERMS_VERSION: Final = "2026-12-23-draft"
PRIVACY_VERSION: Final = "2026-12-25-draft"

# Date, then an optional lower-case suffix.
POLICY_VERSION_PATTERN: Final = r"^[0-9]{4}-[0-9]{2}-[0-9]{2}(-[a-z0-9]{1,20})?$"
