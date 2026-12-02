import { describe, expect, it } from "vitest";
import { getOrderDestination } from "../destination";

const address = {
  firstName: "Ana",
  lastName: "Pérez",
  address1: "Domicilio de checkout 100",
  address2: "Dpto viejo",
  city: "Ciudad anterior",
  state: "Buenos Aires",
  zipCode: "8000",
  phone: "2915551234",
  country: "Argentina",
};

describe("prepared shipment destination", () => {
  it("projects the prepared recipient and address without mutating the checkout snapshot", () => {
    const original = { ...address };
    const prepared = {
      recipientName: "María de los Ángeles del Valle",
      recipientEmail: "destino@example.test",
      recipientPhone: "3515554321",
      streetName: "Nueva calle",
      streetNumber: "250",
      floor: "2",
      apartment: "B",
      city: "Córdoba",
      provinceCode: "X",
      postalCode: "5000",
    };
    expect(
      getOrderDestination(original, prepared, "checkout@example.test"),
    ).toEqual({
      recipientEmail: "destino@example.test",
      shippingAddress: {
        ...address,
        recipientName: prepared.recipientName,
        address1: "Nueva calle 250",
        address2: "Piso 2, Dpto B",
        city: "Córdoba",
        state: "Córdoba",
        zipCode: "5000",
        phone: "3515554321",
      },
    });
    expect(original).toEqual(address);
    expect(original).not.toHaveProperty("recipientName");
    // A full recipient name never gets guessed into a first/last name pair.
    expect(
      getOrderDestination(original, prepared, null).shippingAddress,
    ).toMatchObject({
      firstName: "Ana",
      lastName: "Pérez",
      recipientName: prepared.recipientName,
    });
  });

  it("clears an old apartment when the corrected street has no floor/apartment", () => {
    expect(
      getOrderDestination(
        address,
        { streetName: "Nueva", streetNumber: "10", floor: "", apartment: "" },
        null,
      ).shippingAddress.address2,
    ).toBeNull();
  });

  it("falls back safely for legacy or malformed preparation values", () => {
    for (const preparation of [
      undefined,
      null,
      [],
      "bad",
      {
        recipientEmail: "invalid",
        streetName: "Partial",
        recipientName: 10,
        provinceCode: "?",
      },
    ]) {
      expect(
        getOrderDestination(address, preparation, "checkout@example.test"),
      ).toMatchObject({
        recipientEmail: "checkout@example.test",
        shippingAddress: { ...address, recipientName: "Ana Pérez" },
      });
    }
  });
});
