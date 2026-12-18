from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade():
    # Keep the legacy email column so existing vote records are preserved.
    # New votes are associated with the authenticated account through user_id.
    op.execute(
        "ALTER TABLE votes ADD COLUMN user_id INTEGER REFERENCES users (id) ON DELETE SET NULL"
    )


def downgrade():
    with op.batch_alter_table("votes") as batch_op:
        batch_op.drop_column("user_id")
