# Provision the PA5 marking accounts

Apply migration 005 with the migration owner before deploying the role
endpoint. Keep the existing two marking members in the same group and a
third marking member outside it. Each has the default account role, member.

Create two dedicated sign-ins in the project's Supabase Auth dashboard for
the business and admin markers. Use each to open the app once so its verified
Auth subject has an application user ID. Copy their two distinct Auth UUIDs
from the dashboard. In the SQL editor, run the following as the database
owner after substituting the UUIDs. A missing application user or duplicate
subject causes the whole statement to fail. Repeating it with the same
subjects preserves the assignments.

```sql
INSERT INTO travel_planner.account_roles (user_id, role)
VALUES
  ((SELECT id FROM travel_planner.users WHERE auth_subject = '<business UUID>'::uuid), 'business'),
  ((SELECT id FROM travel_planner.users WHERE auth_subject = '<admin UUID>'::uuid), 'admin')
ON CONFLICT (user_id) DO UPDATE SET role = EXCLUDED.role;
```

Sign in as each of the five accounts and open the profile page. Check its
role against the assignment, then verify group membership with the two
members and the outsider. Give Role C the sign-in details privately for
the untracked ACCESS.md in the submission zip.
