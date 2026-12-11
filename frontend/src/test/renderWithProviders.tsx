import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router";
import { vi } from "vitest";

type Routes = Record<string, unknown>;

export function refusal(status: number, code: string, message: string): Response {
  return new Response(JSON.stringify({ detail: { code, message } }), { status, headers: { "Content-Type": "application/json" } });
}

/** Stub fetch so each API path (without query string) returns the given JSON, or a whole Response such as refusal(). */
export function stubApi(routes: Routes) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input.toString();
    const path = url.replace(/^.*\/api\/v1/, "").split("?")[0] ?? "";
    if (!(path in routes)) return new Response(JSON.stringify({ detail: { code: "not_found", message: path } }), { status: 404 });
    const answer = routes[path];
    if (answer instanceof Response) return answer.clone();
    return new Response(JSON.stringify(answer), { status: 200, headers: { "Content-Type": "application/json" } });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** The last request with this method: its path and JSON body. */
export function sent(fetchMock: ReturnType<typeof stubApi>, method: string): { path: string; body: unknown } | null {
  const calls = fetchMock.mock.calls as unknown as [string, RequestInit][];
  const call = calls.filter(([, init]) => init.method === method).at(-1);
  if (!call) return null;
  return { path: call[0].replace(/^.*\/api\/v1/, ""), body: call[1].body ? JSON.parse(String(call[1].body)) : null };
}

export function renderWithProviders(ui: ReactElement, { route = "/" }: { route?: string } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}
