// Agents Office as a Mac app: a window on the office in your own folder. The app holds no office itself,
// so what is in that folder is what you see. Building and installing: install.sh
import AppKit
import CryptoKit
import WebKit

let env = ProcessInfo.processInfo.environment          // the two AGENTS_OFFICE values are only for trying a second copy
let home = FileManager.default.homeDirectoryForCurrentUser.path
func real(_ path: String) -> String { guard let p = realpath(path, nil) else { return path }; defer { free(p) }; return String(cString: p) }
let root = real(env["AGENTS_OFFICE_FOLDER"] ?? Bundle.main.object(forInfoDictionaryKey: "OfficeFolder") as? String ?? home + "/Projects/agents-office")
/// Your own settings, in the same order as office/config.py. Reading them can take long: if the office is in Documents, macOS first asks for permission.
func readSettings() -> [String: Any] {
    var all: [String: Any] = [:]
    for name in ["office.config.json", "office.local.json"] {
        guard let data = FileManager.default.contents(atPath: root + "/" + name), let one = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { continue }
        all.merge(one) { $1 }
    }
    return all
}
var settings: [String: Any]?        // nil = not read yet
var port: Int { Int(env["AGENTS_OFFICE_PORT"] ?? "") ?? settings?["port"] as? Int ?? 8765 }
var base: URL { URL(string: "http://127.0.0.1:\(port)/")! }
let logFile = home + "/Library/Logs/Agents Office.log"
var dutch: Bool { settings.map { $0["language"] as? String == "nl" } ?? (Locale.preferredLanguages.first?.hasPrefix("nl") == true) }
func T(_ english: String, _ nl: String) -> String { dutch ? nl : english }

struct Problem: Error { let title: String, text: String }

// MARK: - The server

/// Last change of files, also if an update brings old dates along from a zip: hence ctime and not mtime.
/// Off the main thread: if your office is in Documents, macOS may first ask you for permission.
func newestChange(_ paths: [String]) async -> Date { await Task.detached { newest(paths) }.value }
func newest(_ paths: [String]) -> Date {
    var newest = 0.0
    func look(_ path: String) {
        var s = stat()
        guard lstat(path, &s) == 0 else { return }
        if s.st_mode & S_IFMT == S_IFDIR {
            for name in (try? FileManager.default.contentsOfDirectory(atPath: path)) ?? [] where name != "__pycache__" && !name.hasPrefix(".") { look(path + "/" + name) }
        } else {
            newest = max(newest, Double(s.st_ctimespec.tv_sec) + Double(s.st_ctimespec.tv_nsec) / 1e9)
        }
    }
    paths.forEach { look(root + "/" + $0) }
    return Date(timeIntervalSince1970: newest)
}

@discardableResult
func run(_ exe: String, _ args: [String]) async -> (code: Int32, out: String) {
    await withCheckedContinuation { done in
        DispatchQueue.global().async {
            let p = Process(), pipe = Pipe()
            p.executableURL = URL(fileURLWithPath: exe); p.arguments = args
            p.standardOutput = pipe; p.standardError = FileHandle.nullDevice; p.standardInput = FileHandle.nullDevice
            guard (try? p.run()) != nil else { return done.resume(returning: (-1, "")) }
            let data = pipe.fileHandleForReading.readDataToEndOfFile()
            p.waitUntilExit()
            done.resume(returning: (p.terminationStatus, String(decoding: data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)))
        }
    }
}

@MainActor
final class Office {
    enum Answer { case nothing, silent, ours(since: Date), otherOffice, stranger }

    private var child: Process?
    var quitting = false       // you quit while the server was still waiting for macOS
    private var restartedFor = Date.distantPast
    private let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 6; c.connectionProxyDictionary = [:]
        return URLSession(configuration: c)
    }()

    /// Same mark as OFFICE_ID in server.py: does the server that answers belong to our folder?
    private let id = SHA256.hash(data: Data(root.utf8)).map { String(format: "%02x", $0) }.joined().prefix(12)

    func ask() async -> Answer {
        do {
            let (data, reply) = try await session.data(from: base.appendingPathComponent("api/health"))
            let said = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
            if let said, said["office"] as? String == String(id), let up = said["uptime"] as? Double { return .ours(since: Date(timeIntervalSinceNow: -up)) }
            let server = (reply as? HTTPURLResponse)?.value(forHTTPHeaderField: "Server") ?? ""
            return server.hasPrefix("AgentsOffice/") ? .otherOffice : .stranger
        } catch let e as URLError where e.code == .cannotConnectToHost { return .nothing } catch { return .silent }
    }

    /// Makes sure the office from our folder runs, with the code that is there now. Returns whether something was (re)started.
    /// slow: called when the server keeps us waiting.
    func ensure(slow: @escaping () -> Void) async throws -> Bool {
        var answer = await ask()
        for _ in 0..<3 { if case .silent = answer { answer = await ask() } }
        switch answer {
        case .nothing: break
        case .ours(let since):
            let code = await newestChange(["server.py", "office", "office.config.json", "office.local.json", "widget"])
            if code <= since || code == restartedFor { return false }
            if Date().timeIntervalSince(code) < 5 { try await Task.sleep(for: .seconds(6)); return try await ensure(slow: slow) }   // still being copied
            restartedFor = code
            try await stop()
        case .otherOffice:
            let pid = await listener(), place = await folder(pid)
            let title = T("Another Agents Office is already open", "Er staat al een ander Agents Office open")
            let a = NSAlert()
            a.messageText = title
            a.informativeText = T("That one runs from this folder:\n\(place)\n\nThis app belongs to:\n\(root)", "Dat draait uit deze map:\n\(place)\n\nDeze app hoort bij:\n\(root)")
            a.addButton(withTitle: T("Close that one and open mine", "Sluit die en open de mijne")); a.addButton(withTitle: T("Cancel", "Annuleer"))
            guard a.runModal() == .alertFirstButtonReturn else { throw Problem(title: title, text: place) }
            try await stop()
        case .silent:
            throw Problem(title: T("The office does not answer", "Het kantoor antwoordt niet"),
                          text: T("Something runs on port \(port), but it does not respond. ", "Er draait iets op poort \(port), maar het reageert niet. ") + permission)
        case .stranger:
            throw Problem(title: T("Another program is using the place of the office", "Een ander programma gebruikt de plek van het kantoor"),
                          text: T("Something on port \(port) is not Agents Office. Close it first, or give your office another \"port\" in office.local.json and open this app again.",
                                  "Op poort \(port) draait iets dat geen Agents Office is. Sluit dat eerst, of geef je kantoor een andere \"port\" in office.local.json en open deze app opnieuw."))
        }
        try await start(slow)
        return true
    }

    /// What may be going on if nothing happens for a while.
    var permission: String {
        T("macOS may be waiting for your permission to open a folder. Look for a macOS window with the button Allow; it can be behind other windows. After that this window goes on by itself.",
          "Misschien wacht macOS op jouw toestemming om een map te openen. Zoek een venster van macOS met de knop Sta toe; het kan achter andere vensters staan. Daarna gaat dit venster vanzelf verder.")
    }

    private func start(_ slow: () -> Void) async throws {
        guard FileManager.default.fileExists(atPath: root + "/server.py") else {
            throw Problem(title: T("Your office is not where it was", "Je kantoor staat niet meer op zijn plek"),
                          text: T("It should be in this folder:\n\(root)\n\nDid you move it? Then run mac-app/install.sh in the new folder.", "Het hoort in deze map te staan:\n\(root)\n\nHeb je het verplaatst? Start dan mac-app/install.sh in de nieuwe map."))
        }
        let python = try await findPython()
        FileManager.default.createFile(atPath: logFile, contents: nil)
        let log = FileHandle(forWritingAtPath: logFile) ?? .nullDevice
        let p = Process()
        p.executableURL = URL(fileURLWithPath: python)
        p.arguments = ["server.py", "--port", String(port)]
        p.currentDirectoryURL = URL(fileURLWithPath: root)
        // macOS gives an app a bare search path; with this the office finds claude, codex and git just like from the Terminal.
        let tools = [".local/bin", ".npm-global/bin", ".bun/bin"].map { home + "/" + $0 } + ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"]
        p.environment = env.filter { !$0.key.hasPrefix("OFFICE_") }.merging(["PATH": tools.joined(separator: ":"), "LANG": env["LANG"] ?? "en_US.UTF-8", "PYTHONUNBUFFERED": "1"]) { $1 }
        p.standardInput = FileHandle.nullDevice; p.standardOutput = log; p.standardError = log
        let failed = T("The office does not start", "Het kantoor start niet")
        do { try p.run() } catch { throw Problem(title: failed, text: error.localizedDescription) }
        child = p
        for i in 0..<2400 {        // ten minutes: long enough to come back and click Allow
            if case .ours = await ask() { return }
            if !p.isRunning || quitting { break }
            if i == 32 { slow() }
            try await Task.sleep(for: .milliseconds(250))
        }
        if p.isRunning { p.terminate() }
        let tail = ((try? String(contentsOfFile: logFile, encoding: .utf8)) ?? "").suffix(600)
        throw Problem(title: failed, text: tail.isEmpty ? T("The server gave no answer. ", "Er kwam geen antwoord van de server. ") + permission : String(tail))
    }

    private func findPython() async throws -> String {
        let fw = "/Library/Frameworks/Python.framework/Versions/"
        for p in [fw + "3.14/bin/python3.14", fw + "3.13/bin/python3.13", fw + "3.12/bin/python3.12", "/opt/homebrew/bin/python3.13", "/opt/homebrew/bin/python3.12", "/opt/homebrew/bin/python3", "/usr/local/bin/python3", "/usr/bin/python3"]
        where FileManager.default.isExecutableFile(atPath: p) {
            if await run(p, ["-c", "import sys; sys.exit(sys.version_info < (3, 9))"]).code == 0 { return p }
        }
        throw Problem(title: T("Python 3 was not found", "Python 3 is niet gevonden"), text: T("The office needs Python 3.9 or newer. Install it from python.org and open this app again.", "Het kantoor heeft Python 3.9 of nieuwer nodig. Installeer het van python.org en open deze app opnieuw."))
    }

    private func listener() async -> pid_t { pid_t(await run("/usr/sbin/lsof", ["-nP", "-t", "-iTCP:\(port)", "-sTCP:LISTEN"]).out.split(separator: "\n").first ?? "") ?? 0 }

    private func folder(_ pid: pid_t) async -> String {
        let out = await run("/usr/sbin/lsof", ["-a", "-p", String(pid), "-d", "cwd", "-Fn"]).out
        return out.split(separator: "\n").first { $0.hasPrefix("n") }.map { String($0.dropFirst()) } ?? T("unknown", "onbekend")
    }

    /// Stops the office on our port the way Ctrl+C does, also if it was started from the Terminal.
    func stop() async throws {
        let cannot = T("The office does not stop", "Het kantoor stopt niet"), answer = await ask()
        if case .nothing = answer { return }
        if case .stranger = answer { throw Problem(title: T("This is not Agents Office", "Dit is geen Agents Office"), text: T("The other program is left alone.", "Het andere programma blijft met rust.")) }
        let pid = await listener()
        var sure = pid > 1 ? await run("/bin/ps", ["-o", "command=", "-p", String(pid)]).out.contains("server.py") : false
        if case .silent = answer, sure { sure = real(await folder(pid)) == root }      // it does not say who it is: then only if it runs from our folder
        guard sure else { throw Problem(title: cannot, text: T("It is not clear which program runs the office.", "Het is niet duidelijk welk programma het kantoor draait.")) }
        for (signal, tries) in [(SIGINT, 32), (SIGTERM, 16)] {
            kill(pid, signal)
            for _ in 0..<tries {
                try? await Task.sleep(for: .milliseconds(250))
                if kill(pid, 0) != 0 || child.map({ $0.processIdentifier == pid && !$0.isRunning }) == true { child = nil; return }
            }
        }
        throw Problem(title: cannot, text: T("Process \(pid) does not respond.", "Het proces \(pid) reageert niet."))
    }
}

// MARK: - The windows

@MainActor
final class App: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, WKScriptMessageHandler {
    let office = Office()
    var main: NSWindow?
    var others: [NSWindow] = []
    var shown = Date.distantPast        // which state of the pages the main window shows; distantPast = no office in view yet
    var busy = false, broken = false, leaving = false

    func applicationDidFinishLaunching(_ n: Notification) {
        buildMenu()
        let slow = Task { try await Task.sleep(for: .seconds(1.5)); openMain() }      // then at least there is a window that says what it waits for
        Task {
            settings = await Task.detached { readSettings() }.value
            slow.cancel()
            buildMenu(); openMain()
            await check()
            let t = Timer(timeInterval: 60, repeats: true) { _ in Task { @MainActor in if !self.broken { await self.check() } } }
            t.tolerance = 20
            RunLoop.main.add(t, forMode: .common)
        }
    }
    func applicationDidBecomeActive(_ n: Notification) { if !broken { Task { await check() } } }
    func applicationShouldHandleReopen(_ s: NSApplication, hasVisibleWindows: Bool) -> Bool { openMain(); return false }
    func applicationShouldTerminateAfterLastWindowClosed(_ s: NSApplication) -> Bool { false }

    /// Does the right office run, and is the page you see up to date? Runs when opening, when you return to the app and every minute.
    func check() async {
        if busy || leaving || settings == nil { return }
        busy = true; defer { busy = false }
        do {
            let restarted = try await office.ensure(slow: { [self] in
                shown = .distantPast
                (main?.contentView as? WKWebView)?.loadHTMLString(page(T("Your office is opening", "Je kantoor gaat open"), office.permission), baseURL: nil)
            })
            broken = false
            guard let web = main?.contentView as? WKWebView else { return }
            let pages = await newestChange(["web"])
            if restarted || shown == .distantPast || (pages > shown && Date().timeIntervalSince(pages) > 5) {
                shown = pages
                if web.url?.host == base.host { web.reloadFromOrigin() } else { web.load(URLRequest(url: base)) }
            }
        } catch {
            broken = true; shown = .distantPast
            let p = error as? Problem ?? Problem(title: T("Something went wrong", "Er ging iets mis"), text: error.localizedDescription)
            (main?.contentView as? WKWebView)?.loadHTMLString(page(p.title, p.text, retry: true), baseURL: nil)
        }
    }

    func page(_ title: String, _ text: String, retry: Bool = false) -> String {
        func esc(_ s: String) -> String { s.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;") }
        return """
        <!doctype html><meta charset="utf-8"><meta name="color-scheme" content="dark"><style>body{margin:0;height:100vh;display:grid;place-content:center;text-align:center;background:#0f172a;color:#e2e8f0;font:16px -apple-system}
        h1{font-size:22px;margin:0 0 8px}p{color:#94a3b8;max-width:640px;margin:0 auto;white-space:pre-wrap;overflow-wrap:anywhere}a{display:inline-block;margin:24px auto 0;padding:10px 20px;border-radius:10px;background:#0f766e;color:#fff;text-decoration:none;font-weight:600}</style>
        <div><h1>\(esc(title))</h1><p>\(esc(text))</p>\(retry ? "<a href='agentsoffice:again'>\(T("Try again", "Probeer opnieuw"))</a>" : "")</div>
        """
    }

    func openMain() {
        if let w = main { if w.isMiniaturized { w.deminiaturize(nil) }; w.makeKeyAndOrderFront(nil); NSApp.activate(); return }
        let c = WKWebViewConfiguration()
        c.preferences.isElementFullscreenEnabled = true
        c.preferences.javaScriptCanOpenWindowsAutomatically = true
        c.preferences.shouldPrintBackgrounds = true
        c.userContentController.add(self, name: "office")
        c.userContentController.addUserScript(WKUserScript(source: """
            window.print = () => webkit.messageHandlers.office.postMessage({ print: true });
            if (navigator.clipboard) navigator.clipboard.writeText = async (t) => { webkit.messageHandlers.office.postMessage({ copy: String(t) }); };
            """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        let w = window(WKWebView(frame: .zero, configuration: c), NSSize(width: 1440, height: 900), "Agents Office")
        w.setFrameAutosaveName("office")
        main = w; shown = .distantPast; broken = false
        (w.contentView as? WKWebView)?.loadHTMLString(page(T("Your office is opening", "Je kantoor gaat open"), settings == nil ? office.permission : T("One moment.", "Een ogenblik.")), baseURL: nil)
        w.makeKeyAndOrderFront(nil)
        NSApp.activate()
        Task { while busy { try? await Task.sleep(for: .milliseconds(100)) }; await check() }
    }

    func window(_ web: WKWebView, _ size: NSSize, _ title: String) -> NSWindow {
        web.navigationDelegate = self; web.uiDelegate = self
        web.underPageBackgroundColor = NSColor(red: 0.06, green: 0.09, blue: 0.16, alpha: 1)
        let w = NSWindow(contentRect: NSRect(origin: .zero, size: size), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        w.title = title; w.contentView = web; w.delegate = self
        w.isReleasedWhenClosed = false; w.tabbingMode = .disallowed
        w.appearance = NSAppearance(named: .darkAqua)
        w.collectionBehavior.insert(.fullScreenPrimary)
        w.center()
        return w
    }

    /// Window closed = page gone, so nothing is drawn any more. The office itself keeps running.
    func windowWillClose(_ n: Notification) {
        guard let w = n.object as? NSWindow else { return }
        if w === main { main = nil } else { others.removeAll { $0 === w } }
        DispatchQueue.main.async { w.contentView = nil }
    }

    // MARK: Navigation: the office in the app, everything else in your normal browser

    func isOffice(_ u: URL?) -> Bool { u?.scheme == "http" && u?.host == base.host && u?.port == base.port }

    func webView(_ web: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        let u = a.request.url
        if u?.scheme == "agentsoffice" { decisionHandler(.cancel); shown = .distantPast; Task { await check() }; return }
        if a.shouldPerformDownload && (u?.scheme == "blob" || isOffice(u)) { return decisionHandler(.download) }
        if isOffice(u) || u?.scheme == "about" {
            if web.window !== main, a.targetFrame?.isMainFrame == true { web.window?.makeKeyAndOrderFront(nil) }
            return decisionHandler(.allow)
        }
        outside(u); decisionHandler(.cancel)
    }

    func webView(_ web: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? {
        guard isOffice(a.request.url) else { outside(a.request.url); return nil }
        let new = WKWebView(frame: .zero, configuration: c)
        let w = window(new, NSSize(width: f.width?.doubleValue ?? 1240, height: f.height?.doubleValue ?? 860), "Agents Office")
        others.append(w)
        w.makeKeyAndOrderFront(nil)
        return new
    }

    func outside(_ u: URL?) { if let u, ["http", "https"].contains(u.scheme ?? "") { NSWorkspace.shared.open(u) } }
    func webViewDidClose(_ web: WKWebView) { web.window?.close() }
    func webViewWebContentProcessDidTerminate(_ web: WKWebView) { web.reload() }

    func webView(_ web: WKWebView, didFinish nav: WKNavigation!) {
        guard isOffice(web.url) else { return }
        web.window?.title = web === main?.contentView ? "Agents Office" : web.title ?? "Agents Office"
    }

    // MARK: Copying, printing (PDF) and saving CSV

    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard isOffice(m.frameInfo.request.url), let web = m.webView, let w = web.window, let body = m.body as? [String: Any] else { return }
        if let text = body["copy"] as? String { NSPasteboard.general.clearContents(); NSPasteboard.general.setString(text, forType: .string); return }
        let info = NSPrintInfo.shared.copy() as! NSPrintInfo      // the document itself already has the margins
        info.topMargin = 0; info.bottomMargin = 0; info.leftMargin = 0; info.rightMargin = 0
        info.paperSize = NSSize(width: 595.28, height: 841.89)
        let op = web.printOperation(with: info)
        op.jobTitle = web.title; op.view?.frame = NSRect(origin: .zero, size: info.paperSize)
        op.runModal(for: w, delegate: nil, didRun: nil, contextInfo: nil)
    }

    func webView(_ web: WKWebView, navigationAction a: WKNavigationAction, didBecome d: WKDownload) { d.delegate = self }

    func download(_ d: WKDownload, decideDestinationUsing r: URLResponse, suggestedFilename name: String, completionHandler done: @escaping @MainActor (URL?) -> Void) {
        let p = NSSavePanel()
        p.nameFieldStringValue = name
        guard p.runModal() == .OK, let to = p.url else { return done(nil) }
        try? FileManager.default.removeItem(at: to)     // you already confirmed replacing it in the save window
        done(to)
    }

    func download(_ d: WKDownload, didFailWithError e: Error, resumeData: Data?) {
        if (e as NSError).code != NSURLErrorCancelled { NSAlert(error: e).runModal() }
    }

    // MARK: Quitting

    func applicationShouldTerminate(_ s: NSApplication) -> NSApplication.TerminateReply {
        if leaving { return .terminateLater }
        if settings == nil { return .terminateNow }
        // When you log out or restart the Mac, macOS gives a reason; then stay out of the way.
        let macStops = NSAppleEventManager.shared().currentAppleEvent?.attributeDescriptor(forKeyword: AEKeyword(kAEQuitReason)) != nil
        if !macStops {
            let a = NSAlert()
            a.messageText = T("Do you want to stop the whole office?", "Wil je het hele kantoor stoppen?")
            a.informativeText = T("Then live measuring and the iPhone widget also stop until you open the app again. The office catches up on hours from the logs later, as long as you open it at least once every four weeks.",
                                  "Dan staan ook het live meten en de iPhone-widget stil tot je de app weer opent. Uren uit de logs haalt het kantoor later in, zolang je het minstens eens per vier weken opent.")
            a.addButton(withTitle: T("Keep the office running", "Laat het kantoor doorlopen")); a.addButton(withTitle: T("Stop the office", "Stop het kantoor")); a.addButton(withTitle: T("Cancel", "Annuleer"))
            switch a.runModal() {
            case .alertFirstButtonReturn: (others + [main].compactMap { $0 }).forEach { $0.close() }; return .terminateCancel
            case .alertSecondButtonReturn: break
            default: return .terminateCancel
            }
        }
        leaving = true; office.quitting = true
        Task {
            while busy { try? await Task.sleep(for: .milliseconds(100)) }
            do { try await office.stop(); s.reply(toApplicationShouldTerminate: true) } catch {
                if macStops { return s.reply(toApplicationShouldTerminate: true) }
                leaving = false; office.quitting = false
                let a = NSAlert(); a.messageText = (error as? Problem)?.title ?? T("Stopping failed", "Stoppen lukte niet"); a.informativeText = (error as? Problem)?.text ?? ""
                a.runModal(); s.reply(toApplicationShouldTerminate: false)
            }
        }
        return .terminateLater
    }

    // MARK: Menu

    @objc func refresh() { broken = false; shown = .distantPast; if main == nil { openMain() } else { Task { await check() } } }
    @objc func showMain() { openMain() }

    func buildMenu() {
        let bar = NSMenu()
        func add(_ title: String, _ items: [(String, Selector, String)?]) -> NSMenu {
            let m = NSMenu(title: title)
            for i in items { if let i { m.addItem(withTitle: i.0, action: i.1, keyEquivalent: i.2) } else { m.addItem(.separator()) } }
            let top = NSMenuItem(); top.submenu = m; bar.addItem(top)
            return m
        }
        _ = add("Agents Office", [(T("About Agents Office", "Over Agents Office"), #selector(NSApplication.orderFrontStandardAboutPanel(_:)), ""), nil, (T("Hide Agents Office", "Verberg Agents Office"), #selector(NSApplication.hide(_:)), "h"), nil,
                                 (T("Quit Agents Office", "Stop Agents Office"), #selector(NSApplication.terminate(_:)), "q")])
        _ = add(T("Edit", "Wijzig"), [(T("Undo", "Herstel"), Selector(("undo:")), "z"), (T("Redo", "Opnieuw"), Selector(("redo:")), "Z"), nil, (T("Cut", "Knip"), #selector(NSText.cut(_:)), "x"), (T("Copy", "Kopieer"), #selector(NSText.copy(_:)), "c"),
                           (T("Paste", "Plak"), #selector(NSText.paste(_:)), "v"), (T("Select all", "Selecteer alles"), #selector(NSText.selectAll(_:)), "a")])
        let view = add(T("View", "Weergave"), [(T("Reload the office", "Vernieuw kantoor"), #selector(refresh), "r"), (T("Full screen", "Volledig scherm"), #selector(NSWindow.toggleFullScreen(_:)), "f")])
        view.items.last?.keyEquivalentModifierMask = [.command, .control]
        NSApp.windowsMenu = add(T("Window", "Venster"), [(T("Office", "Kantoor"), #selector(showMain), "0"), nil, (T("Minimise", "Minimaliseer"), #selector(NSWindow.performMiniaturize(_:)), "m"), (T("Close window", "Sluit venster"), #selector(NSWindow.performClose(_:)), "w")])
        NSApp.mainMenu = bar
    }
}

let delegate = MainActor.assumeIsolated { App() }
NSApplication.shared.delegate = delegate
NSApplication.shared.setActivationPolicy(.regular)
NSApplication.shared.run()
