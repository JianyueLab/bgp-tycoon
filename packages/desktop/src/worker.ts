/// <reference lib="webworker" />
import { createGame } from "@bgp-tycoon/game";
import { serve, type Port } from "./rpc.ts";

serve(self as unknown as Port, createGame());
