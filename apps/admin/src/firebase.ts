import { getApps, initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth } from "firebase/auth";

const firebaseApp =
  getApps().find((app) => app.name === "admin") ??
  initializeApp(
    {
      apiKey: "demo-api-key",
      authDomain: "demo-tohfa.firebaseapp.com",
      projectId: "demo-tohfa",
      appId: "demo-tohfa-admin",
    },
    "admin",
  );

export const auth = getAuth(firebaseApp);

connectAuthEmulator(auth, "http://127.0.0.1:9099", {
  disableWarnings: true,
});
