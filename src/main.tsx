import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { applyInstallPrefs } from "./installPrefs";
document.addEventListener("contextmenu", e => { e.preventDefault(); }, true);
async function bootstrap() {
  try { await applyInstallPrefs(); } catch {}
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(<React.StrictMode><App /></React.StrictMode>);
}
void bootstrap();
