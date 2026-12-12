import text from "../../registry/ROOTS.txt?raw";
import { parseRegistry } from "./registry";

/** Registry embedded at build time. Detects accidental or unregistered changes relative to this build; not authenticity. */
export const EMBEDDED_REGISTRY = parseRegistry(text);
