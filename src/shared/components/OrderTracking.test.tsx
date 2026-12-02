// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrderTracking } from "./OrderTracking";

const snapshot = {
  trackingNumber: "TRACK100",
  status: "EN DISTRIBUCIÓN",
  events: [
    {
      date: "03-11-2026 12:00",
      description: "EN DISTRIBUCIÓN",
      location: "CÓRDOBA",
    },
  ],
};
let fetchMock: ReturnType<typeof vi.fn>;
let visibility: "visible" | "hidden";
function response(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), { status });
}
async function advance(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-03T15:00:00Z"));
  visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(
    () => visibility,
  );
  fetchMock = vi.fn(async () =>
    response({
      tracking: snapshot,
      checkedAt: new Date().toISOString(),
      orderStatus: "SHIPPED",
    }),
  );
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("order tracking updates", () => {
  it.each(["micorreo_csv", null, undefined])(
    "uses the official portal for %s shipments without API polling",
    async (workflow) => {
      render(
        <OrderTracking
          workflow={workflow}
          orderId="order-1"
          trackingNumber="TRACK100"
          initialTracking={snapshot}
          initialCheckedAt={new Date(0).toISOString()}
        />,
      );
      await advance(60 * 60_000);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(
        screen.queryByRole("button", { name: "Consultar seguimiento" }),
      ).toBeNull();
      expect(
        screen.getByRole("link", { name: "Seguimiento oficial" }),
      ).toHaveAttribute(
        "href",
        "https://www.correoargentino.com.ar/seguimiento-de-envios",
      );
      expect(
        screen.queryByText("Estado informado por Correo: EN DISTRIBUCIÓN"),
      ).toBeNull();
    },
  );

  it("aborts and ignores an API result when a shipment switches to manual management", async () => {
    let done!: (value: Response) => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          done = resolve;
        }),
    );
    const updated = vi.fn();
    const { rerender } = render(
      <OrderTracking
        workflow="api"
        orderId="order-1"
        trackingNumber="TRACK100"
        onUpdated={updated}
      />,
    );
    const signal = fetchMock.mock.calls[0][1].signal as AbortSignal;
    rerender(
      <OrderTracking
        workflow="micorreo_csv"
        orderId="order-1"
        trackingNumber="TRACK100"
        onUpdated={updated}
      />,
    );
    await act(async () =>
      done(response({ tracking: snapshot, orderStatus: "DELIVERED" })),
    );
    expect(signal.aborted).toBe(true);
    expect(updated).not.toHaveBeenCalled();
    await advance(60 * 60_000);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(
      screen.queryByText("Estado informado por Correo: EN DISTRIBUCIÓN"),
    ).toBeNull();
  });
  it("loads on opening and waits fifteen minutes before requesting another snapshot", async () => {
    render(
      <OrderTracking
        workflow="api"
        orderId="order-1"
        trackingNumber="TRACK100"
      />,
    );
    await advance();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(
      screen.getByText("Estado informado por Correo: EN DISTRIBUCIÓN"),
    ).toBeTruthy();
    await advance(14 * 60_000);
    expect(fetchMock).toHaveBeenCalledOnce();
    await advance(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("uses a fresh initial snapshot and refreshes an expired one when the tab becomes visible", async () => {
    visibility = "hidden";
    render(
      <OrderTracking
        workflow="api"
        orderId="order-1"
        trackingNumber="TRACK100"
        initialTracking={snapshot}
        initialCheckedAt={new Date().toISOString()}
      />,
    );
    await advance(20 * 60_000);
    expect(fetchMock).not.toHaveBeenCalled();
    visibility = "visible";
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    await advance();
    expect(fetchMock).toHaveBeenCalledOnce();
    visibility = "hidden";
    await advance(20 * 60_000);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("prevents overlapping requests, reports delivery once and stops terminal polling", async () => {
    let resolve!: (value: Response) => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((done) => {
          resolve = done;
        }),
    );
    const updated = vi.fn();
    render(
      <OrderTracking
        workflow="api"
        orderId="order-1"
        trackingNumber="TRACK100"
        onUpdated={updated}
      />,
    );
    await advance(20 * 60_000);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(
      screen.getByRole("button", { name: "Consultando..." }),
    ).toBeDisabled();
    await act(async () =>
      resolve(
        response({
          tracking: { ...snapshot, status: "ENTREGADO" },
          checkedAt: new Date().toISOString(),
          orderStatus: "DELIVERED",
          terminal: true,
        }),
      ),
    );
    expect(updated).toHaveBeenCalledExactlyOnceWith({
      orderStatus: "DELIVERED",
    });
    await advance(30 * 60_000);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("preserves cached movements on failure, backs off automatic retries and allows an explicit retry", async () => {
    fetchMock.mockResolvedValueOnce(
      response({ message: "Correo no respondió" }, 502),
    );
    render(
      <OrderTracking
        workflow="api"
        orderId="order-1"
        trackingNumber="TRACK100"
        initialTracking={snapshot}
        initialCheckedAt={new Date(Date.now() - 20 * 60_000).toISOString()}
      />,
    );
    await advance();
    expect(
      screen.getByText("Estado informado por Correo: EN DISTRIBUCIÓN"),
    ).toBeTruthy();
    expect(screen.getByRole("status")).toHaveTextContent("Correo no respondió");
    await advance(14 * 60_000);
    expect(fetchMock).toHaveBeenCalledOnce();
    fireEvent.click(
      screen.getByRole("button", { name: "Consultar seguimiento" }),
    );
    await advance();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("aborts an old shipment request and ignores its late response after the code changes", async () => {
    let first!: (value: Response) => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((done) => {
          first = done;
        }),
    );
    fetchMock.mockResolvedValueOnce(
      response({
        tracking: {
          ...snapshot,
          trackingNumber: "TRACK200",
          status: "EN CAMINO",
        },
        checkedAt: new Date().toISOString(),
        orderStatus: "SHIPPED",
      }),
    );
    const { rerender } = render(
      <OrderTracking
        workflow="api"
        orderId="order-1"
        trackingNumber="TRACK100"
      />,
    );
    const signal = fetchMock.mock.calls[0][1].signal as AbortSignal;
    rerender(
      <OrderTracking
        workflow="api"
        orderId="order-1"
        trackingNumber="TRACK200"
      />,
    );
    await advance();
    expect(signal.aborted).toBe(true);
    await act(async () =>
      first(
        response({ tracking: snapshot, checkedAt: new Date().toISOString() }),
      ),
    );
    expect(
      screen.getByText("Estado informado por Correo: EN CAMINO"),
    ).toBeTruthy();
    expect(
      screen.queryByText("Estado informado por Correo: EN DISTRIBUCIÓN"),
    ).toBeNull();
  });
});
