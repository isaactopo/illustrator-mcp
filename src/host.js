import { spawn } from 'node:child_process';

const literal = value => JSON.stringify(value);

// Long-lived automation process: avoids starting osascript/PowerShell for every operation.
// Protocol: one line in (script path), one line out: "ready", "ok" or "error<TAB>number<TAB>message".
export function hostCommand(platform, app, timeout) {
  if (platform === 'darwin') {
    const target = app ? `application ${literal(app)}` : 'application id "com.adobe.illustrator"';
    const source = `use framework "Foundation"
use scripting additions
on reply(theText)
  set theLine to current application's NSString's stringWithString:(theText & linefeed)
  (current application's NSFileHandle's fileHandleWithStandardOutput())'s writeData:(theLine's dataUsingEncoding:4)
end reply
set theInput to current application's NSFileHandle's fileHandleWithStandardInput()
my reply("ready")
repeat
  set theLine to ""
  repeat until theLine ends with linefeed
    set theData to theInput's availableData()
    if ((theData's |length|()) as integer) is 0 then return
    set theLine to theLine & ((current application's NSString's alloc()'s initWithData:theData encoding:4) as text)
  end repeat
  set theFile to POSIX file (text 1 thru -2 of theLine)
  try
    tell ${target}
      try
        get version
      end try
      with timeout of ${Math.ceil(timeout / 1000) + 5} seconds
        do javascript theFile
      end timeout
    end tell
    my reply("ok")
  on error theMessage number theNumber
    set theLines to paragraphs of theMessage
    set AppleScript's text item delimiters to " "
    set theMessage to theLines as text
    set AppleScript's text item delimiters to ""
    my reply("error" & tab & theNumber & tab & theMessage)
  end try
end repeat`;
    return { file: '/usr/bin/osascript', args: ['-e', source] };
  }
  const quote = s => "'" + s.replace(/'/g, "''") + "'";
  const source = `$ErrorActionPreference='Stop'
$in=New-Object System.IO.StreamReader([Console]::OpenStandardInput(),(New-Object System.Text.UTF8Encoding($false)))
$out=New-Object System.IO.StreamWriter([Console]::OpenStandardOutput(),(New-Object System.Text.UTF8Encoding($false)))
$out.AutoFlush=$true
$app=$null
$out.WriteLine('ready')
while(($line=$in.ReadLine()) -ne $null){
  try{
    if($app -ne $null){try{$null=$app.Version}catch{$app=$null}}
    if($app -eq $null){$app=New-Object -ComObject ${quote(app || 'Illustrator.Application')}}
    $null=$app.DoJavaScriptFile($line)
    $out.WriteLine('ok')
  }catch{
    $e=$_.Exception
    $app=$null
    $out.WriteLine("error\`t$($e.HResult)\`t$($e.Message -replace '[\\r\\n]+',' ')")
  }
}`;
  return { file: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(source, 'utf16le').toString('base64')] };
}

export class ScriptHost {
  constructor({ platform, app, timeout, idle = 600000, startup = 10000, command = hostCommand(platform, app, timeout) }) {
    Object.assign(this, { timeout, idle, startup, command, child: null, waiting: null, buffer: '', stderr: '' });
  }

  // Resolves false when a persistent process cannot run here; nothing has been sent to Illustrator then.
  async start() {
    if (this.child) return true;
    const child = spawn(this.command.file, this.command.args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    this.child = child; this.buffer = ''; this.stderr = '';
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => { if (this.child === child) this.receive(chunk); });
    child.stderr.on('data', chunk => { this.stderr = (this.stderr + chunk).slice(-4096); });
    child.stdin.on('error', () => {});
    const gone = reason => {
      if (this.child !== child) return;
      this.child = null;
      this.settle('error\t0\tAutomation process ended: ' + (this.stderr.trim() || reason));
    };
    child.on('error', error => gone(error.message));
    child.on('close', code => gone(`exit code ${code}`));
    const ready = await this.line(this.startup);
    if (ready === 'ready') { this.rest(); return true; }
    this.stop();
    return false;
  }

  receive(chunk) {
    this.buffer += chunk;
    let end;
    while ((end = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, end).replace(/\r$/, '');
      this.buffer = this.buffer.slice(end + 1);
      this.settle(line);
    }
  }

  settle(line) { const waiting = this.waiting; this.waiting = null; waiting?.(line); }

  line(timeout) {
    return new Promise(resolve => {
      const timer = setTimeout(() => this.settle('timeout'), timeout);
      this.waiting = value => { clearTimeout(timer); resolve(value); };
    });
  }

  async run(script, timeout = this.timeout) {
    clearTimeout(this.timer);
    for (const handle of this.handles()) handle.ref?.();
    const reply = this.line(timeout);
    this.child.stdin.write(script + '\n');
    const line = await reply;
    if (line === 'ok') { this.rest(); return; }
    // A failed connection may point at a closed Illustrator, so the next call starts afresh.
    this.stop();
    if (line === 'timeout') throw new Error(`timed out after ${timeout} ms`);
    const [, number, ...message] = line.split('\t');
    throw Object.assign(new Error(message.join(' ') || line), { number: Number(number) });
  }

  handles() { const c = this.child; return c ? [c, c.stdin, c.stdout, c.stderr] : []; }

  // An idle host must not keep Node alive or stay around for ever.
  rest() {
    for (const handle of this.handles()) handle.unref?.();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.stop(), this.idle);
    this.timer.unref();
  }

  stop() {
    clearTimeout(this.timer);
    const child = this.child;
    this.child = null;
    if (child) { child.stdin.end(); child.kill(); }
  }
}
