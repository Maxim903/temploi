import "./env";
import { ensureSchema, getSql } from "../lib/db";

ensureSchema()
  .then(() => console.log("Schéma OK"))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => getSql().end());
