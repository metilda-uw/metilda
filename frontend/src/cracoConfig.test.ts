// The settings of the development server ("npm start"), from craco.config.js.
import cracoConfig from "../craco.config";

// Applies our settings to the ones that react-scripts prepared, the way CRACO does it.
function devServerSettings(prepared: any) {
  const { devServer }: any = cracoConfig;
  return typeof devServer === "function" ? devServer(prepared) : { ...prepared, ...devServer };
}

describe("development server settings", () => {
  it("allows localhost when this computer has no network address", () => {
    const settings = devServerSettings({ allowedHosts: [undefined], port: 3000 });

    expect(settings).toEqual({ allowedHosts: ["localhost"], port: 3000 });
  });

  it("keeps the network address when there is one", () => {
    const prepared = { allowedHosts: ["192.168.1.20"], port: 3000 };

    expect(devServerSettings(prepared)).toEqual(prepared);
  });

  it("keeps a setting that is not a list", () => {
    const prepared = { allowedHosts: "all", port: 3000 };

    expect(devServerSettings(prepared)).toEqual(prepared);
  });
});
