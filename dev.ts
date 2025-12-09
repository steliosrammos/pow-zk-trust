#!/usr/bin/env -S deno run -A
import dev from "$fresh/dev.ts";

await dev(import.meta.url, "./main.ts");
