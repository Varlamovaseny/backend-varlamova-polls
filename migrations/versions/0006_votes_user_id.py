from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade():
    # Keep historical email-based votes, but new votes belong to an authenticated user.
    op.execute(
        """
        CREATE TABLE votes_new (
            id      INTEGER PRIMARY KEY AUTOINCREMENT,
            poll_id INTEGER NOT NULL REFERENCES polls (id) ON DELETE CASCADE,
            option  TEXT    NOT NULL,
            email   TEXT,
            user_id INTEGER REFERENCES users (id) ON DELETE SET NULL
        )
        """
    )
    op.execute(
        """
        INSERT INTO votes_new (id, poll_id, option, email)
        SELECT id, poll_id, option, email FROM votes
        """
    )
    op.execute("DROP TABLE votes")
    op.execute("ALTER TABLE votes_new RENAME TO votes")
    op.execute("CREATE INDEX IF NOT EXISTS idx_votes_poll_id ON votes (poll_id)")


def downgrade():
    # Preserve all votes; authenticated votes receive a clearly synthetic legacy email.
    op.execute(
        """
        CREATE TABLE votes_old (
            id      INTEGER PRIMARY KEY AUTOINCREMENT,
            poll_id INTEGER NOT NULL REFERENCES polls (id) ON DELETE CASCADE,
            option  TEXT    NOT NULL,
            email   TEXT    NOT NULL
        )
        """
    )
    op.execute(
        """
        INSERT INTO votes_old (id, poll_id, option, email)
        SELECT v.id, v.poll_id, v.option,
               COALESCE(v.email, u.username || '@legacy.invalid', 'unknown@legacy.invalid')
        FROM votes v LEFT JOIN users u ON u.id = v.user_id
        """
    )
    op.execute("DROP TABLE votes")
    op.execute("ALTER TABLE votes_old RENAME TO votes")
    op.execute("CREATE INDEX IF NOT EXISTS idx_votes_poll_id ON votes (poll_id)")
