import { defineConfig } from "@revyl/verify";

export default defineConfig({
  targets: {
    web: {
      platform: "web",
      app: {
        url: process.env.NULLWITNESS_URL || "https://zuhalsicimkaradavut.com/nullwitness/",
        name: "NullWitness",
      },
      viewport: {
        width: 1440,
        height: 900,
      },
    },
  },
});
