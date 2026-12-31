import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

const PROJECT_ID = "demo-tohfa";
const AUTH_EMULATOR_HOST = "127.0.0.1:9099";
const allowedRoles = new Set(["admin", "staff"]);

function refuse(message) {
  console.error(`Refusing to run: ${message}`);
  process.exit(1);
}

function readProjectFromFirebaseConfig() {
  const config = process.env.FIREBASE_CONFIG;
  if (!config) return undefined;

  try {
    const parsed = JSON.parse(config);
    return parsed.projectId ?? parsed.project_id;
  } catch {
    refuse("FIREBASE_CONFIG is not valid JSON.");
  }
}

for (const variable of ["GCLOUD_PROJECT", "GOOGLE_CLOUD_PROJECT", "FIREBASE_PROJECT"]) {
  const projectId = process.env[variable];
  if (projectId && projectId !== PROJECT_ID) {
    refuse(`${variable} points to a non-demo project.`);
  }
}

const configuredProjectId = readProjectFromFirebaseConfig();
if (configuredProjectId && configuredProjectId !== PROJECT_ID) {
  refuse("FIREBASE_CONFIG points to a non-demo project.");
}

const requestedProjectIndex = process.argv.indexOf("--project");
if (
  requestedProjectIndex !== -1 &&
  process.argv[requestedProjectIndex + 1] !== PROJECT_ID
) {
  refuse("Only --project demo-tohfa is allowed.");
}

if (
  process.env.FIREBASE_AUTH_EMULATOR_HOST &&
  process.env.FIREBASE_AUTH_EMULATOR_HOST !== AUTH_EMULATOR_HOST &&
  process.env.FIREBASE_AUTH_EMULATOR_HOST !== "localhost:9099"
) {
  refuse("FIREBASE_AUTH_EMULATOR_HOST must point to the local Auth emulator.");
}

if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
  refuse("Unset GOOGLE_APPLICATION_CREDENTIALS; this local script needs no service account.");
}

const email = process.env.EMULATOR_USER_EMAIL?.trim();
const password = process.env.EMULATOR_USER_PASSWORD;
const role = process.env.EMULATOR_USER_ROLE;

if (!email || !password || !role) {
  refuse("Set EMULATOR_USER_EMAIL, EMULATOR_USER_PASSWORD, and EMULATOR_USER_ROLE.");
}
if (!allowedRoles.has(role)) {
  refuse("EMULATOR_USER_ROLE must be admin or staff.");
}
if (password.length < 6) {
  refuse("Password must be at least 6 characters.");
}

process.env.FIREBASE_AUTH_EMULATOR_HOST = AUTH_EMULATOR_HOST;

const app =
  getApps().find((candidate) => candidate.name === "demo-tohfa-auth-script") ??
  initializeApp({ projectId: PROJECT_ID }, "demo-tohfa-auth-script");
const auth = getAuth(app);

let user;
try {
  user = await auth.getUserByEmail(email);
} catch (error) {
  if (error.code !== "auth/user-not-found") {
    throw error;
  }
  user = await auth.createUser({ email, password });
}

user = await auth.updateUser(user.uid, { password });
await auth.setCustomUserClaims(user.uid, { role });
const verifiedUser = await auth.getUser(user.uid);
if (verifiedUser.customClaims?.role !== role) {
  throw new Error("The Auth emulator did not persist the requested role claim.");
}

console.log(`Emulator user ${email} is ready with role=${role} (project ${PROJECT_ID}).`);
