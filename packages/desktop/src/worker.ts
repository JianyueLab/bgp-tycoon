/// <reference lib="webworker" />
import { serve, type Port } from "./rpc.ts";
import { createStubGame } from "./stub-game.ts";

serve(self as unknown as Port, createStubGame());
