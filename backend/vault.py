"""Keys the owner pastes into Studio → Connections. Encrypted before they touch the database and
never sent back to the browser."""
import base64
import hashlib
import os
from typing import Optional

from cryptography.fernet import Fernet, InvalidToken


def _box() -> Fernet:
    digest = hashlib.sha256(b"morro-connections:" + os.environ["JWT_SECRET"].encode()).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def lock(value: str) -> str:
    return _box().encrypt(value.encode()).decode()


def unlock(value: str) -> Optional[str]:
    try:
        return _box().decrypt((value or "").encode()).decode()
    except InvalidToken:
        return None
