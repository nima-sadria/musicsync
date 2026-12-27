import React, { useEffect, useState } from "react";
import { UserRound, UsersRound, UserPlus, Save, ImagePlus } from "lucide-react";
import { api } from "./Curator";
type User = { id: string; username: string; first: string; last: string; avatar?: string; role: string };
export function AccountManager() {
  const [me, setMe] = useState<User>();
  const [users, setUsers] = useState<User[]>([]);
  const [form, setForm] = useState({ username: "", first: "", last: "", avatar: "", current: "", password: "" });
  const [newUser, setNew] = useState({ username: "", first: "", last: "", password: "" });
  const [creating, create] = useState(false);
  const [message, msg] = useState("");
  const [busy, setBusy] = useState(false);
  async function refresh() {
    const r = await api("account");
    setMe(r.me); setUsers(r.users);
    setForm({ username: r.me.username, first: r.me.first, last: r.me.last, avatar: r.me.avatar || "", current: "", password: "" });
  }
  useEffect(() => { void refresh().catch(e => msg(String(e))); }, []);
  async function submit(e: React.FormEvent, adding = false) {
    e.preventDefault(); setBusy(true); msg("");
    try {
      await api(adding ? "account/users" : "account/profile", adding ? newUser : form);
      if (adding) { setNew({ username: "", first: "", last: "", password: "" }); create(false); }
      await refresh(); msg(adding ? "User created." : "Profile saved.");
    } catch (e) { msg(String(e)); } finally { setBusy(false); }
  }
  async function image(file?: File) {
    if (!file) return;
    if (!["image/png","image/jpeg","image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) {
      msg("Choose a JPEG, PNG or WebP under 10 MB."); return;
    }
    try {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement("canvas"); canvas.width = canvas.height = 256;
      const n = Math.min(bitmap.width, bitmap.height);
      canvas.getContext("2d")!.drawImage(bitmap, (bitmap.width-n)/2, (bitmap.height-n)/2,n,n,0,0,256,256);
      bitmap.close(); setForm(f => ({ ...f, avatar: canvas.toDataURL("image/jpeg", .85) }));
    } catch { msg("Unable to read image."); }
  }
  return <section className="ms-manager"><div className="ms-heading"><div><h2>Account manager</h2><p>Manage your profile and shared workspace access.</p></div></div>
    {message && <p role="status">{message}</p>}
    {me && <div className="ms-account-grid"><form className="ms-form" onSubmit={e => void submit(e)}>
      <h3><UserRound /> Your profile</h3>
      <div className="ms-avatar">{form.avatar ? <img src={form.avatar} width="64" height="64" alt="Profile" /> : <UserRound />}
        <label className="ms-upload"><ImagePlus /> Change photo<input hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={e => void image(e.target.files?.[0])} /></label>
        {form.avatar && <button type="button" onClick={() => setForm(f => ({ ...f, avatar: "" }))}>Remove</button>}</div>
      <div className="ms-pair">{(["first","last"] as const).map(k => <label key={k}>{k === "first" ? "First name" : "Last name"}
        <input autoComplete={k === "first" ? "given-name" : "family-name"} maxLength={80} value={form[k]} onChange={e => setForm({ ...form, [k]: e.target.value })} /></label>)}</div>
      <label>Username<input autoComplete="username" spellCheck={false} required minLength={3} maxLength={64} value={form.username} onChange={e => setForm({ ...form, username: e.target.value })} /></label>
      <label>Current password<input type="password" autoComplete="current-password" required value={form.current} onChange={e => setForm({ ...form, current: e.target.value })} /></label>
      <label>New password<input type="password" autoComplete="new-password" minLength={8} placeholder="Leave blank to keep current" value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} /></label>
      <button className="primary" disabled={busy}><Save /> Save profile</button>
    </form>
    {me.role === "admin" && <div className="ms-form"><h3><UsersRound /> Workspace users</h3>
      <p>Members share access to this workspace’s files and playlists.</p>
      {users.map(u => <div className="ms-user-row" key={u.id}><UserRound /><span><strong>{[u.first,u.last].filter(Boolean).join(" ") || u.username}</strong><small>{u.username} · {u.role}</small></span></div>)}
      {creating ? <form className="ms-form" onSubmit={e => void submit(e, true)}>
        {(["first","last","username","password"] as const).map(k => <label key={k}>{k}<input type={k === "password" ? "password" : "text"}
          autoComplete={k === "password" ? "new-password" : k === "username" ? "username" : "off"} required={k === "username" || k === "password"}
          minLength={k === "password" ? 8 : k === "username" ? 3 : undefined} value={newUser[k]} onChange={e => setNew({ ...newUser, [k]: e.target.value })} /></label>)}
        <button className="primary" disabled={busy}>Create user</button><button type="button" onClick={() => create(false)}>Cancel</button>
      </form> : <button onClick={() => create(true)}><UserPlus /> Add user</button>}
    </div>}</div>}
  </section>;
}
