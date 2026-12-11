/** Admin screens (PRD F5): users and roles, audit log. */
import { useAudit, useSetRole, useUsers } from "../../api/hooks";
import type { Role } from "../../api/types";
import { formatStamp } from "../upload/uploadLabels";
import { ErrorLine } from "./ErrorLine";

const ROLES: Role[] = ["student", "moderator", "admin"];

export function UsersTab() {
  const users = useUsers();
  const setRole = useSetRole();
  if (users.isPending) return <p className="text-sm text-ink-3">Loading users…</p>;
  if (users.isError) return <ErrorLine error={users.error} />;
  return (
    <div className="space-y-2">
      <ErrorLine error={setRole.error} />
      <table className="data-table w-full">
        <thead>
          <tr>
            <th scope="col">Email</th>
            <th scope="col">Role</th>
            <th scope="col">Joined</th>
          </tr>
        </thead>
        <tbody>
          {users.data.map((u) => (
            <tr key={u.id}>
              <th scope="row" className="font-normal">
                {u.email}
              </th>
              <td>
                <select
                  aria-label={`Role for ${u.email}`}
                  className="field h-9 w-auto"
                  value={u.role}
                  disabled={setRole.isPending}
                  onChange={(e) => setRole.mutate({ id: u.id, role: e.target.value as Role })}
                >
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </td>
              <td className="text-ink-2">{formatStamp(u.created_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AuditTab() {
  const audit = useAudit();
  if (audit.isPending) return <p className="text-sm text-ink-3">Loading audit log…</p>;
  if (audit.isError) return <ErrorLine error={audit.error} />;
  return (
    <div className="overflow-x-auto">
      <table className="data-table w-full">
        <thead>
          <tr>
            <th scope="col">When</th>
            <th scope="col">Who</th>
            <th scope="col">Action</th>
            <th scope="col">Target</th>
            <th scope="col">Detail</th>
          </tr>
        </thead>
        <tbody>
          {audit.data.map((a) => (
            <tr key={a.id}>
              <td className="whitespace-nowrap text-ink-2">{formatStamp(a.at)}</td>
              <td className="text-xs">{a.actor_email ?? "system"}</td>
              <td className="font-mono text-xs">{a.action}</td>
              <td className="font-mono text-xs">{a.target}</td>
              <td className="max-w-[24rem] truncate font-mono text-xs text-ink-2">{a.detail ? JSON.stringify(a.detail) : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
