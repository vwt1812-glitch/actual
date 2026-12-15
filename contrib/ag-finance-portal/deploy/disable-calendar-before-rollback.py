#!/usr/bin/env python3
"""Lock calendar-only accounts before starting a portal version without this role."""
import json
from pathlib import Path
import sqlite3
import sys


def lock_calendar_accounts(filename):
    path = Path(filename).resolve(strict=True)
    if not path.is_file():
        raise ValueError('Existing portal database required')
    db = sqlite3.connect(path.as_uri() + '?mode=rw', uri=True, timeout=30)
    try:
        db.execute('BEGIN IMMEDIATE')
        count = db.execute("SELECT count(*) FROM users WHERE role='calendar' AND enabled<>0").fetchone()[0]
        db.execute("UPDATE users SET enabled=0 WHERE role='calendar'")
        db.execute("DELETE FROM sessions WHERE user IN (SELECT id FROM users WHERE role='calendar')")
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='password_resets'").fetchone():
            db.execute("DELETE FROM password_resets WHERE user IN (SELECT id FROM users WHERE role='calendar')")
        db.execute("INSERT INTO audit(at,actor,action,entity,detail) VALUES(strftime('%Y-%m-%dT%H:%M:%fZ','now'),'operator','user.calendar-compatibility-lock','calendar',?)", (json.dumps({'disabledAccounts': count}),))
        db.commit()
        print(f'Calendar-only accounts safely disabled for rollback: {count}')
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit('Usage: disable-calendar-before-rollback.py EXISTING_PORTAL_DB')
    lock_calendar_accounts(sys.argv[1])
