using System;
using System.Collections.Generic;
using System.Globalization;
using System.Speech.Synthesis;
using System.Text;
using System.Web.Script.Serialization;

// OS voices only. Manuscript input is JSON data and plain text, never executable code/SSML.
public static class NovelSpeech {
    static readonly object OutputLock = new object();
    static readonly object PromptLock = new object();
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 65536 };
    static readonly Dictionary<Prompt, string> Prompts = new Dictionary<Prompt, string>();
    static void Emit(object value) { lock (OutputLock) { Console.WriteLine(Json.Serialize(value)); Console.Out.Flush(); } }
    public static void Main() {
        Console.InputEncoding = new UTF8Encoding(false);
        Console.OutputEncoding = new UTF8Encoding(false);
        using (var voice = new SpeechSynthesizer()) {
            voice.SpeakProgress += delegate(object sender, SpeakProgressEventArgs e) {
                string id; lock (PromptLock) { if (!Prompts.TryGetValue(e.Prompt, out id)) return; }
                Emit(new { type = "word", segment_id = id, start = e.CharacterPosition, length = e.CharacterCount });
            };
            voice.SpeakCompleted += delegate(object sender, SpeakCompletedEventArgs e) {
                string id; lock (PromptLock) { if (!Prompts.TryGetValue(e.Prompt, out id)) return; Prompts.Remove(e.Prompt); }
                Emit(new { type = "done", segment_id = id, cancelled = e.Cancelled, error = e.Error == null ? "" : "音声の再生に失敗しました" });
            };
            string line;
            while ((line = Console.ReadLine()) != null) {
                string requestId = "";
                try {
                    if (line.Length > 65536) throw new Exception("音声入力の容量上限です");
                    var input = Json.Deserialize<Dictionary<string, object>>(line);
                    requestId = (string)input["id"];
                    string command = (string)input["command"];
                    if (command == "voices") {
                        var installed = new List<object>();
                        foreach (var item in voice.GetInstalledVoices()) if (item.Enabled) installed.Add(new { name = item.VoiceInfo.Name, culture = item.VoiceInfo.Culture.Name });
                        Emit(new { type = "response", id = requestId, voices = installed });
                    } else if (command == "speak") {
                        string text = (string)input["text"];
                        if (text.Length > 16384) throw new Exception("一段落の音声入力上限です");
                        int rate = Convert.ToInt32(input["rate"], CultureInfo.InvariantCulture);
                        if (rate < -10 || rate > 10) throw new Exception("再生速度が不正です");
                        voice.SelectVoice((string)input["voice"]);
                        voice.Rate = rate;
                        voice.SpeakAsyncCancelAll();
                        lock (PromptLock) { Prompts.Clear(); }
                        if (input.ContainsKey("wave_file")) voice.SetOutputToWaveFile((string)input["wave_file"]); else voice.SetOutputToDefaultAudioDevice();
                        var prompt = new Prompt(text, SynthesisTextFormat.Text);
                        lock (PromptLock) { Prompts[prompt] = (string)input["segment_id"]; }
                        try { voice.SpeakAsync(prompt); } catch { lock (PromptLock) { Prompts.Remove(prompt); } throw; }
                        Emit(new { type = "response", id = requestId, started = true });
                    } else if (command == "pause") { voice.Pause(); Emit(new { type = "response", id = requestId, paused = true }); }
                    else if (command == "resume") { voice.Resume(); Emit(new { type = "response", id = requestId, resumed = true }); }
                    else if (command == "stop") { voice.SpeakAsyncCancelAll(); lock (PromptLock) { Prompts.Clear(); } voice.Resume(); Emit(new { type = "response", id = requestId, stopped = true }); }
                    else if (command == "close") { voice.SpeakAsyncCancelAll(); break; }
                    else throw new Exception("音声操作が不正です");
                } catch { Emit(new { type = "response", id = requestId, error = "音声操作に失敗しました。利用可能な声と再生装置を確認してください" }); }
            }
        }
    }
}
