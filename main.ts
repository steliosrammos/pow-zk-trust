#!/usr/bin/env -S deno run -A
import { start } from "$fresh/server.ts";
import manifest from "./fresh.gen.ts";

await start(manifest);
