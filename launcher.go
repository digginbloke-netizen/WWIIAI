// Standalone launcher: embeds the game and serves it locally, then opens the
// default browser. Build: see build.sh (cross-compiles a Windows .exe).
package main

import (
	"embed"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os/exec"
	"runtime"
	"strings"
	"time"
)

//go:embed index.html css js vendor assets
var game embed.FS

// Fixed port so campaign saves (browser localStorage is per-origin) persist between runs.
const preferredPort = 17944

func openBrowser(url string) {
	switch runtime.GOOS {
	case "windows":
		exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
	case "darwin":
		exec.Command("open", url).Start()
	default:
		exec.Command("xdg-open", url).Start()
	}
}

// The build stamp embedded in js/version.js.
func version() string {
	b, err := game.ReadFile("js/version.js")
	if err != nil {
		return "unknown"
	}
	s := string(b)
	if i := strings.Index(s, "'"); i >= 0 {
		if j := strings.Index(s[i+1:], "'"); j >= 0 {
			return s[i+1 : i+1+j]
		}
	}
	return "unknown"
}

// Version of a copy already serving on the port; ok is false if nothing answers.
func runningVersion(url string) (string, bool) {
	c := http.Client{Timeout: 2 * time.Second}
	resp, err := c.Get(url + "__version")
	if err != nil {
		return "", false
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != 200 {
		return "old", true // a launcher from before version checks
	}
	return strings.TrimSpace(string(b)), true
}

func main() {
	ver := version()
	url0 := fmt.Sprintf("http://127.0.0.1:%d/", preferredPort)
	ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", preferredPort))
	for err != nil {
		running, ok := runningVersion(url0)
		if !ok {
			break
		}
		if running == ver {
			fmt.Println("Road to Berlin '44 is already running - opening it in your browser.")
			openBrowser(url0)
			time.Sleep(2 * time.Second)
			return
		}
		// an older copy still holds the port: the browser would keep showing the old game
		fmt.Println("An OLDER copy of Road to Berlin '44 is still running (its black window may be")
		fmt.Println("minimised or behind other windows). Close that window, then press Enter here.")
		fmt.Scanln()
		time.Sleep(500 * time.Millisecond)
		ln, err = net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", preferredPort))
	}
	if err != nil {
		ln, err = net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			fmt.Println("Could not start local server:", err)
			fmt.Scanln()
			return
		}
	}
	sub, _ := fs.Sub(game, ".")
	url := fmt.Sprintf("http://%s/", ln.Addr().String())
	fmt.Println("==============================================")
	fmt.Println("  ROAD TO BERLIN '44")
	fmt.Println("==============================================")
	fmt.Println("The game is opening in your web browser.")
	fmt.Println("If it doesn't, open this address manually:")
	fmt.Println("   ", url)
	fmt.Println()
	fmt.Println("You need a modern browser with WebGL 2: Chrome, Edge or Firefox.")
	fmt.Println("On Windows 7, use Chrome 109 or Supermium (fastest), or Firefox 115 ESR (Internet Explorer")
	fmt.Println("can't run the game). If the wrong browser opens, copy the address")
	fmt.Println("above into Chrome or Firefox.")
	fmt.Println()
	fmt.Println("Keep this window open while you play.")
	fmt.Println("Close it to quit the game.")
	fmt.Println()
	fmt.Println("Version:", ver)
	go func() { time.Sleep(400 * time.Millisecond); openBrowser(url) }()
	files := http.FileServer(http.FS(sub))
	http.Serve(ln, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/__version" {
			fmt.Fprint(w, ver)
			return
		}
		// never let the browser reuse game files from an older version
		w.Header().Set("Cache-Control", "no-store")
		files.ServeHTTP(w, r)
	}))
}
