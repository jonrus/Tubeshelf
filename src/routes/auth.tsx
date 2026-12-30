import { Hono } from "hono";
import { deleteCookie, getCookie } from "hono/cookie";
import {
  attemptLogin,
  createSession,
  csrfCheck,
  deleteSession,
  getSessionFromRequest,
  safeRedirectTarget,
  setSessionCookie,
} from "../lib/auth";
import { LoginPage } from "../views/login-page";

const LOGIN_ERRORS = {
  invalid: "Invalid username or password.",
  locked: "Too many attempts, try again later.",
  busy: "Another sign-in is in progress, try again.",
};

export const authRoute = new Hono();

authRoute.use("*", csrfCheck);

authRoute.get("/login", (c) => {
  const from = c.req.query("from");
  if (getSessionFromRequest(c)) {
    return c.redirect(safeRedirectTarget(from), 302);
  }
  return c.html(<LoginPage from={from} />);
});

authRoute.post("/login", async (c) => {
  const body = await c.req.parseBody();
  const username = typeof body.username === "string" ? body.username : "";
  const password = typeof body.password === "string" ? body.password : "";
  const from = typeof body.from === "string" ? body.from : undefined;

  const result = await attemptLogin(username, password);
  if (!result.ok) {
    const error = LOGIN_ERRORS[result.reason];
    return c.html(<LoginPage from={from} error={error} />, 401);
  }

  const { token } = createSession(result.userId);
  setSessionCookie(c, token);
  return c.redirect(safeRedirectTarget(from), 302);
});

authRoute.post("/logout", (c) => {
  const token = getCookie(c, "session");
  if (token) deleteSession(token);
  deleteCookie(c, "session", { path: "/" });
  return c.redirect("/login", 302);
});
