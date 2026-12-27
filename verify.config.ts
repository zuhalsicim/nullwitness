import { defineConfig } from "@revyl/verify";

export default defineConfig({
  targets: {
    web: {
      platform: "web",
      app: {
        appId: "64c3023b-c789-4a00-a5d6-eeff0c90519d",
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
