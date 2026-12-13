import fleet from "@sayedhfatimi/convex-fleet/convex.config.js";
import { defineApp } from "convex/server";

const app = defineApp();
app.use(fleet);

export default app;
