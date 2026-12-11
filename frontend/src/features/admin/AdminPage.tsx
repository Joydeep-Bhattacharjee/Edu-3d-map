/** Staff area. The API enforces every role check; this only hides tabs a user cannot use. */
import type { ReactNode } from "react";
import { Link, Navigate, NavLink, Route, Routes } from "react-router";

import { errorMessage } from "../../api/client";
import { useMe } from "../../api/hooks";
import type { Role } from "../../api/types";
import { useSession } from "../../auth/session";
import { AuditTab, UsersTab } from "./AdminTabs";
import { CampusTab } from "./CampusTab";
import { DataTab } from "./DataTab";
import { ConflictsTab, QueueTab, ReportsTab } from "./ModerationTabs";
import { OverridesTab } from "./OverridesTab";
import { RoomsTab } from "./RoomsTab";
import { SemestersTab } from "./SemestersTab";

const ROLE_RANK: Record<Role, number> = { student: 0, moderator: 1, admin: 2 };

type Tab = { path: string; label: string; minRole: Role; element: ReactNode };

const TABS: Tab[] = [
  { path: "queue", label: "Upload queue", minRole: "moderator", element: <QueueTab /> },
  { path: "conflicts", label: "Conflicts", minRole: "moderator", element: <ConflictsTab /> },
  { path: "reports", label: "Reports", minRole: "moderator", element: <ReportsTab /> },
  { path: "changes", label: "Room changes", minRole: "moderator", element: <OverridesTab /> },
  { path: "semesters", label: "Semesters", minRole: "admin", element: <SemestersTab /> },
  { path: "data", label: "Routine data", minRole: "admin", element: <DataTab /> },
  { path: "campuses", label: "Campuses", minRole: "admin", element: <CampusTab /> },
  { path: "rooms", label: "Rooms", minRole: "admin", element: <RoomsTab /> },
  { path: "users", label: "Users", minRole: "admin", element: <UsersTab /> },
  { path: "audit", label: "Audit log", minRole: "admin", element: <AuditTab /> },
];

/** Absolute on purpose: under "/admin/*" a relative link resolves against the open tab and nests. */
const tabUrl = (tab: Tab) => `/admin/${tab.path}`;

function Gate({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-xl space-y-3 p-6">
      <h1 className="text-2xl font-semibold">{title}</h1>
      {children}
    </div>
  );
}

export default function AdminPage() {
  const token = useSession((s) => s.token);
  const me = useMe();

  if (!token) {
    return (
      <Gate title="Staff sign-in">
        <p className="text-ink-2">Moderators and admins sign in with their university email.</p>
        <Link to="/sign-in" className="btn btn-ink">
          Sign in
        </Link>
      </Gate>
    );
  }
  if (me.isPending) return <p className="p-6 text-sm text-ink-3">Checking your access…</p>;
  if (me.isError) {
    return (
      <Gate title="Could not check your access">
        <p className="text-occupied">{errorMessage(me.error)}</p>
      </Gate>
    );
  }

  const rank = ROLE_RANK[me.data.role];
  const tabs = TABS.filter((t) => rank >= ROLE_RANK[t.minRole]);
  const first = tabs[0];
  if (!first) {
    return (
      <Gate title="No staff access">
        <p className="text-ink-2">Your account ({me.data.email}) is a student account. Ask an admin if you should moderate.</p>
      </Gate>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <nav aria-label="Staff sections" className="overflow-x-auto border-b border-rule bg-paper">
        <ul className="flex min-w-max gap-1 px-3 sm:px-6">
          {tabs.map((t) => (
            <li key={t.path}>
              <NavLink
                to={tabUrl(t)}
                className={({ isActive }) =>
                  `block border-b-2 px-3 py-3 text-sm font-semibold ${isActive ? "border-ink text-ink" : "border-transparent text-ink-2 hover:text-ink"}`
                }
              >
                {t.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-6xl p-4 sm:p-6">
          <Routes>
            {tabs.map((t) => (
              <Route key={t.path} path={t.path} element={t.element} />
            ))}
            <Route path="*" element={<Navigate to={tabUrl(first)} replace />} />
          </Routes>
        </div>
      </div>
    </div>
  );
}
