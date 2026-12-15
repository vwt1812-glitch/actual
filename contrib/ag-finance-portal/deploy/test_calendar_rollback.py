import importlib.util
from pathlib import Path
import sqlite3
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('calendar_rollback', Path(__file__).with_name('disable-calendar-before-rollback.py'))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class CalendarRollbackTest(unittest.TestCase):
    def fixture(self, path):
        db = sqlite3.connect(path)
        db.executescript("""
            CREATE TABLE users(id TEXT PRIMARY KEY,role TEXT,enabled INTEGER);
            CREATE TABLE sessions(hash TEXT,user TEXT);
            CREATE TABLE password_resets(hash TEXT,user TEXT);
            CREATE TABLE audit(at TEXT,actor TEXT,action TEXT,entity TEXT,detail TEXT);
            CREATE TABLE transactions(id TEXT,data TEXT);
            CREATE TABLE documents(id TEXT,blob BLOB);
            INSERT INTO users VALUES('admin','admin',1),('member','member',1),('staff','calendar',1),('inactive','calendar',0);
            INSERT INTO sessions VALUES('one','staff'),('two','inactive'),('three','admin');
            INSERT INTO password_resets VALUES('reset','staff');
            INSERT INTO transactions VALUES('bank','synthetic original');
            INSERT INTO documents VALUES('receipt',X'01020304');
        """)
        db.commit()
        return db

    def test_calendar_tokens_locked_finances_and_other_roles_unchanged(self):
        with tempfile.TemporaryDirectory(prefix='ag-calendar-rollback-') as directory:
            path = Path(directory) / 'portal.sqlite'
            db = self.fixture(path)
            before = [db.execute('SELECT * FROM ' + table).fetchall() for table in ['transactions','documents']]
            module.lock_calendar_accounts(path)
            self.assertEqual(db.execute("SELECT enabled FROM users WHERE role='calendar'").fetchall(), [(0,), (0,)])
            self.assertEqual(db.execute('SELECT * FROM sessions').fetchall(), [('three','admin')])
            self.assertEqual(db.execute('SELECT * FROM password_resets').fetchall(), [])
            self.assertEqual(db.execute("SELECT enabled FROM users WHERE id IN ('admin','member')").fetchall(), [(1,), (1,)])
            self.assertEqual([db.execute('SELECT * FROM ' + table).fetchall() for table in ['transactions','documents']], before)
            self.assertEqual(db.execute("SELECT count(*) FROM audit WHERE action='user.calendar-compatibility-lock'").fetchone()[0],1)
            db.close()

    def test_no_database_is_created_for_a_wrong_path(self):
        with tempfile.TemporaryDirectory(prefix='ag-calendar-rollback-') as directory:
            path = Path(directory) / 'missing.sqlite'
            with self.assertRaises(FileNotFoundError):
                module.lock_calendar_accounts(path)
            self.assertFalse(path.exists())

    def test_sql_failure_rolls_back_account_and_session_changes(self):
        with tempfile.TemporaryDirectory(prefix='ag-calendar-rollback-') as directory:
            path = Path(directory) / 'portal.sqlite'
            db = self.fixture(path)
            db.execute('DROP TABLE audit')
            db.commit()
            with self.assertRaises(sqlite3.OperationalError):
                module.lock_calendar_accounts(path)
            self.assertEqual(db.execute("SELECT enabled FROM users WHERE id='staff'").fetchone()[0],1)
            self.assertEqual(db.execute("SELECT count(*) FROM sessions WHERE user='staff'").fetchone()[0],1)
            db.close()


if __name__ == '__main__':
    unittest.main()
