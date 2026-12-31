import { getApps, initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions } from "firebase/functions";
import { connectStorageEmulator, getStorage } from "firebase/storage";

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
export const db = getFirestore(firebaseApp);
export const functions = getFunctions(firebaseApp);
export const storage = getStorage(firebaseApp);

connectAuthEmulator(auth, "http://127.0.0.1:9099", {
  disableWarnings: true,
});
connectFirestoreEmulator(db, "127.0.0.1", 8080);
connectFunctionsEmulator(functions, "127.0.0.1", 5001);
connectStorageEmulator(storage, "127.0.0.1", 9199);
