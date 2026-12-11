import { NavLink, useLocation, useNavigate } from "react-router";
import type { NavLinkProps } from "react-router";

import { useCampuses, useMe } from "../api/hooks";
import { signOut, useSession } from "../auth/session";
import { useMapStore } from "../store/mapStore";

const NAV = [
  { to: "/", label: "Map", end: true },
  { to: "/list", label: "List", end: false },
  { to: "/routine", label: "My routine", end: false },
  { to: "/upload", label: "Upload", end: false },
];

function navClass({ isActive }: { isActive: boolean }): string {
  return `px-3 py-2 text-sm whitespace-nowrap font-semibold border-b-2 ${isActive ? "border-paper text-paper" : "border-transparent text-paper/80 hover:text-paper"}`;
}

/** Pressing the link of the page on screen must not add a copy of it, or Back would seem to do nothing. */
function PageLink({ to, ...props }: NavLinkProps & { to: string }) {
  const { pathname, state } = useLocation();
  return <NavLink to={to} {...props} {...(pathname === to ? { replace: true, state } : {})} />;
}

function Mark() {
  return (
    <svg viewBox="0 0 32 32" className="size-7" aria-hidden="true">
      <rect width="32" height="32" rx="6" fill="#16181d" />
      <rect x="8" y="8" width="7" height="7" fill="#19763f" />
      <rect x="17" y="8" width="7" height="7" fill="#f4f1ea" />
      <rect x="8" y="17" width="7" height="7" fill="#f4f1ea" />
      <rect x="17" y="17" width="7" height="7" fill="#c8332b" />
    </svg>
  );
}

export function TopBar() {
  const campuses = useCampuses();
  const campus = useMapStore((s) => s.campus);
  const setCampus = useMapStore((s) => s.setCampus);
  const token = useSession((s) => s.token);
  const me = useMe();
  const navigate = useNavigate();
  const isStaff = me.data?.role === "moderator" || me.data?.role === "admin";
  const links = isStaff ? [...NAV, { to: "/admin", label: "Admin", end: false }] : NAV;

  return (
    <header className="bg-brand text-paper [&_*:focus-visible]:outline-paper">
      <div className="flex items-center gap-3 px-3 py-2 sm:px-4">
        <PageLink to="/" className="flex items-center gap-2" aria-label="Campus Twin home">
          <Mark />
          <span className="hidden text-lg font-bold tracking-tight sm:inline">Campus Twin</span>
        </PageLink>

        <div role="group" aria-label="Campus" className="flex rounded-[6px] border border-paper/60 p-0.5">
          {(campuses.data ?? []).map((c) => (
            <button
              key={c.slug}
              type="button"
              aria-pressed={c.slug === campus}
              onClick={() => setCampus(c.slug)}
              className={`rounded-[4px] px-3 py-1.5 text-sm font-semibold ${c.slug === campus ? "bg-paper text-brand" : "text-paper/85 hover:text-paper"}`}
            >
              {c.name.replace(/ Campus$/, "")}
            </button>
          ))}
        </div>

        <nav aria-label="Main" className="ml-2 hidden items-center md:flex">
          {links.map((link) => (
            <PageLink key={link.to} to={link.to} end={link.end} className={navClass}>
              {link.label}
            </PageLink>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-2 text-sm">
          {token && me.data ? (
            <>
              <span className="hidden max-w-[14rem] truncate text-paper/85 lg:inline" title={me.data.email}>
                {me.data.email}
              </span>
              <button type="button" className="btn h-9 px-2 hover:bg-white/15" onClick={() => void signOut().then(() => navigate("/"))}>
                Sign out
              </button>
            </>
          ) : (
            <NavLink to="/sign-in" className="btn h-9 border border-paper/70 hover:bg-white/15">
              Sign in
            </NavLink>
          )}
        </div>
      </div>

      <nav aria-label="Main" className="flex border-t border-white/25 md:hidden">
        {links.map((link) => (
          <PageLink key={link.to} to={link.to} end={link.end} className={(s) => `${navClass(s)} flex-auto text-center max-sm:px-1.5`}>
            {link.label}
          </PageLink>
        ))}
      </nav>
    </header>
  );
}
