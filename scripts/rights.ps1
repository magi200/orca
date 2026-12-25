# Whether a process has administrator rights, and starting one without them. Only for throwaway runners.
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices; using System.Security.Principal;
public static class Rights {
  [DllImport("kernel32", SetLastError = true)] static extern IntPtr OpenProcess(int access, bool inherit, int id);
  [DllImport("advapi32", SetLastError = true)] static extern bool OpenProcessToken(IntPtr process, int access, out IntPtr token);
  [DllImport("kernel32")] static extern bool CloseHandle(IntPtr handle);
  public static string Of(int id) {
    IntPtr process = OpenProcess(0x1000, false, id), token;
    if (process == IntPtr.Zero) return "gone";
    try {
      if (!OpenProcessToken(process, 0xA, out token)) return "unreadable " + Marshal.GetLastWin32Error();
      try { using (var who = new WindowsIdentity(token)) return new WindowsPrincipal(who).IsInRole(WindowsBuiltInRole.Administrator) ? "administrator" : "normal"; }
      finally { CloseHandle(token); }
    } finally { CloseHandle(process); }
  }
}
'@
