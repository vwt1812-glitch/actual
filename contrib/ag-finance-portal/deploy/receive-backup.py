#!/usr/bin/env python3
"""Forced SSH command: accept a bounded encrypted backup, never caller paths/commands."""
import fcntl
import os
from pathlib import Path
import secrets
import signal
import sys
import time

root = Path('/var/lib/ag-finance-backups')
signal.alarm(120)
with (root / '.upload.lock').open('a') as lock:
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    for path in root.glob('portal-*.gpg'):
        if path.is_file() and not path.is_symlink() and path.stat().st_mtime < time.time() - 15 * 86400:
            path.unlink()
    used = sum(path.stat().st_size for path in root.glob('portal-*.gpg') if path.is_file())
    temporary = root / ('incoming-' + secrets.token_hex(16))
    received = 0
    try:
        fd = os.open(temporary, os.O_CREAT | os.O_EXCL | os.O_WRONLY | os.O_NOFOLLOW, 0o600)
        with os.fdopen(fd, 'wb') as output:
            while block := sys.stdin.buffer.read(65536):
                received += len(block)
                if received > 256 * 1024**2 or used + received > 1024**3:
                    raise ValueError('Backup quota exceeded')
                output.write(block)
            output.flush()
            os.fsync(output.fileno())
        if received < 32:
            raise ValueError('Empty backup')
        name = time.strftime('portal-%Y%m%dT%H%M%SZ-', time.gmtime()) + secrets.token_hex(6) + '.gpg'
        temporary.rename(root / name)
        print('Encrypted backup accepted')
    finally:
        temporary.unlink(missing_ok=True)
