import type { Express } from "express";

const MOUNTS = ["/v1"];

type Layer = {
  slash: boolean;
  path?: string;
  match: (path: string) => boolean;
  route?: { path: string; methods: Record<string, boolean> };
  handle: { stack?: Layer[] };
};

function list(stack: Layer[], prefix = ""): string[] {
  return stack.flatMap((layer) => {
    if (layer.route) {
      const { path } = layer.route;
      return Object.keys(layer.route.methods).map((method) =>
        `${method === "_all" ? "ALL" : method.toUpperCase()} ${prefix}${path === "/" && prefix ? "" : path}`);
    }
    if (layer.handle.stack === undefined) return [];
    const mount = layer.slash ? "" : MOUNTS.find((path) => layer.match(path) && layer.path === path);
    if (mount === undefined) throw new Error("A router is mounted on a path this test does not know: add it to MOUNTS");
    return list(layer.handle.stack, prefix + mount);
  });
}

/** Every registered route as "METHOD /path/:parameter". */
export const listRoutePatterns = (app: Express): string[] => list((app as Express & { router: { stack: Layer[] } }).router.stack);

/** The same with the parameters filled in. */
export const listRoutes = (app: Express): string[] => listRoutePatterns(app).map((route) => route.replace(/:\w+/g, "8859f13a-4be4-4260-baae-d45f1b1ec37e").replace(/\*\w+/g, "x"));
