import { httpRouter } from "convex/server";
import { bootedFleet } from "./fleet";
import { route as simHetznerRoute } from "./sim/hetzner";

const http = httpRouter();

http.route({
  path: "/fleet/booted",
  method: "POST",
  handler: bootedFleet.bootedHandler(),
});

for (const method of ["GET", "POST", "PUT", "DELETE"] as const) {
  http.route({
    pathPrefix: "/sim/hetzner/v1/",
    method,
    handler: simHetznerRoute,
  });
}

export default http;
