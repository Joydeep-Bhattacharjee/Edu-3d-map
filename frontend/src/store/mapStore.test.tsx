import { act, render } from "@testing-library/react";
import { StrictMode } from "react";
import { MemoryRouter, useLocation, useNavigate } from "react-router";
import { beforeEach, describe, expect, test } from "vitest";

import { useMapStore } from "./mapStore";
import { hydrateMapStateFromUrl, useUrlSync } from "./useUrlSync";

beforeEach(() => {
  useMapStore.setState(useMapStore.getInitialState(), true);
});

describe("map store", () => {
  test("switching campus clears the selection", () => {
    useMapStore.getState().focusRoom({ buildingId: 1, floorId: 2, roomId: 3 });
    useMapStore.getState().setCampus("novus");
    expect(useMapStore.getState()).toMatchObject({ campus: "novus", buildingId: null, floorId: null, roomId: null });
  });

  test("choosing the same campus keeps the selection", () => {
    useMapStore.getState().focusRoom({ buildingId: 1, floorId: 2, roomId: 3 });
    useMapStore.getState().setCampus("main");
    expect(useMapStore.getState().roomId).toBe(3);
  });

  test("drilling down from building to floor to room", () => {
    const s = useMapStore.getState();
    s.selectBuilding(10, 100);
    expect(useMapStore.getState()).toMatchObject({ buildingId: 10, floorId: 100, roomId: null });
    s.selectRoom(5);
    s.selectFloor(101);
    expect(useMapStore.getState()).toMatchObject({ floorId: 101, roomId: null });
    s.selectBuilding(null);
    expect(useMapStore.getState()).toMatchObject({ buildingId: null, floorId: null });
  });

  test("reset view returns to the campus and nudges the camera", () => {
    useMapStore.getState().focusRoom({ buildingId: 1, floorId: 2, roomId: 3 });
    useMapStore.getState().resetView();
    expect(useMapStore.getState()).toMatchObject({ buildingId: null, roomId: null, cameraNonce: 1 });
  });

  test("time and semester are independent of the selection", () => {
    useMapStore.getState().setMoment({ date: "2026-12-07", time: "09:00" });
    useMapStore.getState().setSemester(2);
    expect(useMapStore.getState()).toMatchObject({ moment: { date: "2026-12-07", time: "09:00" }, semesterId: 2 });
  });
});

describe("shared links", () => {
  test("hydrates a valid link", () => {
    hydrateMapStateFromUrl("?campus=novus&b=4&f=5&r=6&date=2026-12-07&time=09:30");
    expect(useMapStore.getState()).toMatchObject({
      campus: "novus",
      buildingId: 4,
      floorId: 5,
      roomId: 6,
      moment: { date: "2026-12-07", time: "09:30" },
    });
  });

  test("ignores malformed values", () => {
    hydrateMapStateFromUrl("?campus=../../x&b=-1&f=abc&r=1.5&date=2026-12-07&time=25:00");
    expect(useMapStore.getState()).toMatchObject({ campus: "main", buildingId: null, floorId: null, roomId: null, moment: null });
  });

  test.each(["2026-13-45", "2026-02-30", "0000-00-00"])("ignores the impossible date %s", (date) => {
    hydrateMapStateFromUrl(`?date=${date}&time=10:00`);
    expect(useMapStore.getState().moment).toBeNull();
  });

  test("writes the selection back to the URL on map pages", () => {
    let search = "";
    function Probe() {
      useUrlSync();
      search = useLocation().search;
      return null;
    }
    render(
      <MemoryRouter initialEntries={["/list?fallback=webgl"]}>
        <Probe />
      </MemoryRouter>,
    );
    act(() => useMapStore.getState().focusRoom({ buildingId: 10, floorId: 100, roomId: 1 }));
    const params = new URLSearchParams(search);
    expect(params.get("fallback")).toBe("webgl");
    expect(params.get("campus")).toBe("main");
    expect(params.get("r")).toBe("1");
    expect(params.has("date")).toBe(false);
  });

  test("leaves other pages' URLs alone", () => {
    let search = "";
    function Probe() {
      useUrlSync();
      search = useLocation().search;
      return null;
    }
    render(
      <MemoryRouter initialEntries={["/upload"]}>
        <Probe />
      </MemoryRouter>,
    );
    act(() => useMapStore.getState().selectRoom(3));
    expect(search).toBe("");
  });
});

describe("Back and Forward", () => {
  type Router = { search: string; navigate: ReturnType<typeof useNavigate> };

  function renderSync(entry = "/"): Router {
    const router = {} as Router;
    function Probe() {
      useUrlSync();
      router.search = useLocation().search;
      router.navigate = useNavigate();
      return null;
    }
    hydrateMapStateFromUrl(entry.slice(1));
    render(
      <StrictMode>
        <MemoryRouter initialEntries={["/upload", entry]} initialIndex={1}>
          <Probe />
        </MemoryRouter>
      </StrictMode>,
    );
    return router;
  }
  const selection = () => {
    const { buildingId, floorId, roomId } = useMapStore.getState();
    return [buildingId, floorId, roomId];
  };
  const store = useMapStore.getState;

  test("Back closes the room, then the building, then leaves the map", () => {
    const router = renderSync();
    act(() => store().selectBuilding(10, 100));
    act(() => store().selectFloor(101));
    act(() => store().selectRoom(3));
    act(() => void router.navigate(-1));
    expect(selection()).toEqual([10, 101, null]);
    act(() => void router.navigate(-1));
    expect(selection()).toEqual([null, null, null]);
    act(() => void router.navigate(1));
    expect(selection()).toEqual([10, 101, null]);
    act(() => void router.navigate(-2));
    expect(router.search).toBe(""); // the upload page
  });

  test("closing a room by hand leaves no duplicate behind", () => {
    const router = renderSync();
    act(() => store().selectBuilding(10, 100));
    act(() => store().selectRoom(1));
    act(() => store().selectRoom(null));
    expect(selection()).toEqual([10, 100, null]);
    act(() => void router.navigate(-1));
    expect(selection()).toEqual([null, null, null]);
  });

  test("changing the time is not a step, and Back keeps it", () => {
    const router = renderSync();
    act(() => store().setMoment({ date: "2026-12-07", time: "09:00" }));
    act(() => store().selectBuilding(10, 100));
    act(() => void router.navigate(-1));
    expect(selection()).toEqual([null, null, null]);
    expect(store().moment).toEqual({ date: "2026-12-07", time: "09:00" });
  });

  test("a time chosen with a room open survives closing it, and Back still moves", () => {
    const router = renderSync();
    act(() => store().selectBuilding(10, 100));
    act(() => store().selectRoom(1));
    act(() => store().setMoment({ date: "2026-12-07", time: "09:00" }));
    act(() => store().selectRoom(null));
    expect(selection()).toEqual([10, 100, null]);
    expect(router.search).toContain("time=09%3A00");
    act(() => void router.navigate(-1));
    expect(selection()).toEqual([null, null, null]);
    expect(store().moment).toEqual({ date: "2026-12-07", time: "09:00" });
    expect(router.search).toContain("time=09%3A00"); // the link to share says what is shown
  });

  test("Back to another campus forgets the semester of this one", () => {
    const router = renderSync();
    act(() => store().setSemester(1));
    act(() => store().selectBuilding(10, 100));
    act(() => void router.navigate(-1));
    expect(store().semesterId).toBe(1); // same campus
    act(() => store().selectBuilding(10, 100));
    act(() => store().setCampus("novus"));
    act(() => store().setSemester(2));
    act(() => void router.navigate(-1));
    expect(store()).toMatchObject({ campus: "main", semesterId: null });
  });

  test("a link with only a room is completed without trapping Back", () => {
    const router = renderSync("/?r=3");
    act(() => useMapStore.setState({ buildingId: 10, floorId: 101 })); // what useCampusView does
    expect(new URLSearchParams(router.search).get("b")).toBe("10");
    act(() => void router.navigate(-1));
    expect(router.search).toBe("");
  });
});
