import AppKit
import Metal

let pid = Int(CommandLine.arguments[1])!
let app = NSRunningApplication(processIdentifier: pid_t(pid))
app?.activate(options: [])
print("display:", NSScreen.main?.frame as Any, "scale:", NSScreen.main?.backingScaleFactor as Any,
      "Metal:", MTLCreateSystemDefaultDevice()?.name as Any)
for _ in 0..<40 {
    let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
    for info in list as? [[String: Any]] ?? [] {
        guard info["kCGWindowOwnerPID"] as? Int == pid, info["kCGWindowLayer"] as? Int == 0,
              let bounds = info["kCGWindowBounds"] as? [String: NSNumber],
              let width = bounds["Width"], width.intValue >= 500,
              let height = bounds["Height"], height.intValue >= 300,
              let id = info["kCGWindowNumber"] as? Int else { continue }
        print("owner:", pid, "window:", id, "bounds:", bounds)
        let shot = Process()
        shot.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
        shot.arguments = ["-x", "-o", "-l", String(id), CommandLine.arguments[2]]
        try shot.run()
        shot.waitUntilExit()
        exit(shot.terminationStatus)
    }
    Thread.sleep(forTimeInterval: 0.5)
}
print("No visible main window for pid", pid)
exit(1)
