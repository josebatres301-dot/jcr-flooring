import { signInWithPopup, signInWithRedirect } from "firebase/auth";
import { signInMessage, signInWithGoogle } from "./session";

jest.mock("./firebase", () => ({ auth: {}, db: {}, USE_EMULATORS: false }));
jest.mock("firebase/firestore", () => ({ doc: jest.fn(), getDoc: jest.fn() }));
jest.mock("firebase/auth", () => {
  class GoogleAuthProvider { setCustomParameters() {} }
  return { GoogleAuthProvider, signInWithPopup: jest.fn(), signInWithRedirect: jest.fn(), onAuthStateChanged: jest.fn(), getRedirectResult: jest.fn(), signInWithCredential: jest.fn(), signOut: jest.fn() };
});

const realOpen = window.open;
beforeEach(() => {
  window.open = () => {};
  signInWithPopup.mockReset().mockResolvedValue({});
  signInWithRedirect.mockReset().mockResolvedValue();
});
afterAll(() => { window.open = realOpen; });

test("uses the popup in a normal browser", async () => {
  await signInWithGoogle();
  expect(signInWithPopup).toHaveBeenCalledTimes(1);
  expect(signInWithRedirect).not.toHaveBeenCalled();
});

test("uses the full-page sign-in when the browser has no popups", async () => {
  window.open = undefined;
  await signInWithGoogle();
  expect(signInWithPopup).not.toHaveBeenCalled();
  expect(signInWithRedirect).toHaveBeenCalledTimes(1);
});

test("falls back to the full-page sign-in when the popup is blocked", async () => {
  signInWithPopup.mockRejectedValue({ code: "auth/popup-blocked" });
  await signInWithGoogle();
  expect(signInWithRedirect).toHaveBeenCalledTimes(1);
});

test("other errors are still shown", async () => {
  signInWithPopup.mockRejectedValue(Object.assign(new Error("nope"), { code: "auth/unauthorized-domain" }));
  await expect(signInWithGoogle()).rejects.toThrow("nope");
  expect(signInWithRedirect).not.toHaveBeenCalled();
});

test("a browser that blocks sign-in gets a clear next step; other errors keep their own words", () => {
  expect(signInMessage({ code: "auth/internal-error", message: "Firebase: Error (auth/internal-error)." })).toMatch(/Safari or Chrome/);
  expect(signInMessage({ code: "auth/network-request-failed", message: "No network" })).toBe("No network");
});
