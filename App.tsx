import { Image, Text, cleanup, mount, signal, View } from "nsh";
import { Window, titleBar } from "nsh/desktop";
import { OpenCardNative } from "opencard-native";
import logo from "./assets/opencard-logo-ui.svg";

const row = { flexDirection: "row", alignItems: "center", gap: 12 } as const;

function App() {
  const count = signal("0 / 50");
  const latency = signal("p50 pending");
  const state = signal("Starting native event stream");
  const stream = OpenCardNative.createEventStream();
  const windowInfo = JSON.parse(OpenCardNative.windowBackdropInfo()) as {
    hwnd: boolean;
    backdrop: number | null;
    dxc: string | null;
  };
  const windowStatus = windowInfo.hwnd
    ? `Backdrop ${windowInfo.backdrop ?? "n/a"} · DXC ${windowInfo.dxc ? "verified" : "fallback"}`
    : "Native headless host";
  let live = true;
  let loop: Promise<void> = Promise.resolve();
  cleanup(() => {
    live = false;
    stream.close();
    void loop.then(() => stream.dispose());
  });

  async function probe() {
    try {
      OpenCardNative.pushTestBurst(stream);
      let delivered = 0;
      const samples: number[] = [];
      while (delivered < 50) {
        const batch = JSON.parse(await stream.nextBatch()) as {
          kind: string;
          jobId: string;
        }[];
        if (!live) return;
        for (const item of batch) {
          delivered++;
          if (item.jobId !== `wave0:${delivered}`) {
            throw new Error("Unexpected native event order");
          }
          samples.push(stream.ackMs(delivered));
        }
        count.set(`${delivered} / 50`);
        state.set("Waker-driven events delivered");
      }
      samples.sort((a, b) => a - b);
      latency.set(
        `p50 ${samples[24]?.toFixed(3) ?? "n/a"} ms · p95 ${samples[47]?.toFixed(3) ?? "n/a"} ms`,
      );
      const parked = stream.nextBatch();
      state.set("Stream parked; measuring idle wakeups");
      const idle = JSON.parse(await stream.idleSample()) as {
        pending: boolean;
        ms: number;
        polls: number;
        wakes: number;
      };
      if (live) {
        stream.close();
        const end = await parked;
        state.set(
          end === "" && idle.pending && idle.ms >= 2000 && idle.polls === 0 && idle.wakes === 0
            ? "Idle: 0 polls, 0 wakes"
            : "Idle measurement failed",
        );
      }
    } catch {
      if (live) state.set("Native stream error");
    }
  }
  loop = probe();

  return (
    <View style={{ flex: 1, backgroundColor: "#1e1f22bf" }}>
      <View
        testID="titlebar"
        desktop={{ windowDrag: true }}
        style={{
          ...row,
          height: 40,
          paddingLeft: titleBar().left + 22,
          paddingRight: titleBar().right + 16,
          borderBottomWidth: 1,
          borderColor: "#ffffff18",
        }}
      >
        <Image
          src={logo}
          style={{ width: 22, height: 22, tintColor: "#f3f3f5" }}
        />
        <Text style={{ fontSize: 13, fontWeight: "600", color: "#f3f3f5" }}>
          OpenCard
        </Text>
        <View style={{ flex: 1 }} />
        <Text style={{ fontSize: 11, color: "#b4b5ba" }}>Native Shell</Text>
      </View>
      <Text testID="backdrop-info" style={{ fontSize: 10, color: "#b4b5ba" }}>
        {windowStatus}
      </Text>
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 10 }}>
        <Text style={{ fontSize: 18, fontWeight: "600", color: "#f3f3f5" }}>
          OpenCard workspace
        </Text>
        <Text style={{ fontSize: 13, color: "#b4b5ba" }}>{state()}</Text>
        <Text testID="event-count" style={{ fontSize: 12, color: "#b4b5ba" }}>
          {count()}
        </Text>
        <Text testID="event-latency" style={{ fontSize: 11, color: "#b4b5ba" }}>
          {latency()}
        </Text>
      </View>
    </View>
  );
}

mount(() => (
  <Window
    id="main"
    title="OpenCard"
    backdrop="sidebar"
    titleBar={{ style: "hidden", height: 40, controls: "system" }}
    defaultSize={{ width: 960, height: 640 }}
    minSize={{ width: 640, height: 420 }}
  >
    {App}
  </Window>
));
