import { FirebaseError } from "firebase/app";
import {
  getIdTokenResult,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from "firebase/auth";
import { useEffect, useState, type FormEvent } from "react";
import { auth } from "./firebase";

type AuthView = "loading" | "signed-out" | "checking" | "authorized" | "denied" | "error";
type StaffRole = "admin" | "staff";

export function App() {
  const [view, setView] = useState<AuthView>("loading");
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<StaffRole | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    return onAuthStateChanged(
      auth,
      async (signedInUser) => {
        setErrorMessage("");
        setRole(null);
        setUser(signedInUser);

        if (!signedInUser) {
          setView("signed-out");
          return;
        }

        setView("checking");
        try {
          const token = await getIdTokenResult(signedInUser, true);
          const claimRole = token.claims.role;

          if (claimRole === "admin" || claimRole === "staff") {
            setRole(claimRole);
            setView("authorized");
            return;
          }

          setView("denied");
        } catch (error) {
          setErrorMessage(
            error instanceof Error ? error.message : "Role verify nahi ho saka.",
          );
          setView("error");
        }
      },
      (error) => {
        setErrorMessage(error.message);
        setView("error");
      },
    );
  }, []);

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage("");
    setView("checking");

    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      setPassword("");
    } catch (error) {
      setErrorMessage(
        error instanceof FirebaseError ? error.message : "Login nahi ho saka.",
      );
      setView("signed-out");
    }
  }

  async function handleLogout() {
    setErrorMessage("");
    try {
      await signOut(auth);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Logout nahi ho saka.");
    }
  }

  if (view === "loading" || view === "checking") {
    return <main className="auth-shell"><p role="status">Checking access...</p></main>;
  }

  if (view === "authorized") {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <div>
            <p className="eyebrow">Tohfa Luxe</p>
            <h1>Admin panel</h1>
            <p>Signed in as {user?.email} ({role}).</p>
          </div>
          <button className="secondary-button" onClick={handleLogout} type="button">
            Logout
          </button>
        </section>
      </main>
    );
  }

  if (view === "denied" || view === "error") {
    return (
      <main className="auth-shell">
        <section aria-labelledby="access-title" className="auth-card">
          <div>
            <p className="eyebrow">Tohfa Luxe</p>
            <h1 id="access-title">
              {view === "denied" ? "Access nahi hai" : "Access verify nahi ho saka"}
            </h1>
            <p>
              {view === "denied"
                ? "Admin panel ke liye admin ya staff role chahiye."
                : errorMessage}
            </p>
          </div>
          <button className="secondary-button" onClick={handleLogout} type="button">
            Logout
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className="auth-shell">
      <section aria-labelledby="login-title" className="auth-card">
        <div>
          <p className="eyebrow">Tohfa Luxe</p>
          <h1 id="login-title">Admin login</h1>
          <p>Staff account se sign in karein.</p>
        </div>
        <form className="login-form" onSubmit={handleLogin}>
          <label htmlFor="email">Email</label>
          <input
            autoComplete="username"
            id="email"
            onChange={(event) => setEmail(event.target.value)}
            required
            type="email"
            value={email}
          />
          <label htmlFor="password">Password</label>
          <input
            autoComplete="current-password"
            id="password"
            onChange={(event) => setPassword(event.target.value)}
            required
            type="password"
            value={password}
          />
          {errorMessage && <p className="error-message" role="alert">{errorMessage}</p>}
          <button className="primary-button" type="submit">
            Sign in
          </button>
        </form>
      </section>
    </main>
  );
}
