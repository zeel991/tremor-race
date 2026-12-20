import "./polyfills";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./theme.css";
import { Root } from "./Root";

createRoot(document.getElementById("root")!).render(<Root />);
