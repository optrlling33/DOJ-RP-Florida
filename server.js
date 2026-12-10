require("dotenv").config();
const express = require("express");
const session = require("express-session");
const SQLiteStore = require("connect-sqlite3")(session);
const Database = require("better-sqlite3");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const crypto = require("crypto");
const path = require("path");

const app = express();
app.set("trust proxy", 1);
const PORT = Number(process.env.PORT || 3000);
const db = new Database(process.env.DB_PATH || "./data/dojrp.sqlite");
db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS applications (
 id INTEGER PRIMARY KEY AUTOINCREMENT, rpName TEXT NOT NULL, discordUsername TEXT NOT NULL,
 department TEXT NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Pending',
 submittedAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, reviewedBy TEXT
);
CREATE TABLE IF NOT EXISTS staff (
 id INTEGER PRIMARY KEY AUTOINCREMENT, discordId TEXT NOT NULL UNIQUE,
 displayName TEXT NOT NULL, position TEXT NOT NULL, department TEXT NOT NULL,
 createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS announcements (
 id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, category TEXT NOT NULL,
 body TEXT NOT NULL, authorId TEXT NOT NULL, createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`);
const admins = new Set((process.env.ADMIN_DISCORD_IDS || "").split(",").map(x=>x.trim()).filter(Boolean));
const staffIds = new Set((process.env.STAFF_DISCORD_IDS || "").split(",").map(x=>x.trim()).filter(Boolean));
if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
 console.warn("WARNING: Set SESSION_SECRET to a random value of at least 32 characters.");
}
app.use(helmet({contentSecurityPolicy:false}));
app.use(express.json({limit:"30kb"}));
app.use(session({
 store:new SQLiteStore({db:"sessions.sqlite",dir:process.env.DATA_DIR||"./data"}),
 secret:process.env.SESSION_SECRET || "development-only-change-this-secret-please",
 resave:false,saveUninitialized:false,
 cookie:{httpOnly:true,sameSite:"lax",secure:process.env.NODE_ENV==="production",maxAge:1000*60*60*12}
}));
app.use(express.static(path.join(__dirname,"public")));
const limiter=rateLimit({windowMs:15*60*1000,limit:80,standardHeaders:"draft-7",legacyHeaders:false});
app.use("/api",limiter);
const adminOnly=(req,res,next)=>{if(!req.session.user)return res.status(401).json({error:"Sign in with Discord first."});if(!admins.has(req.session.user.id))return res.status(403).json({error:"Administrator access required."});next()};
const validText=(v,max=1500)=>typeof v==="string"&&v.trim().length>0&&v.trim().length<=max;
function safeUser(user){return {id:user.id,username:user.username,avatar:user.avatar,isAdmin:admins.has(user.id),isStaff:staffIds.has(user.id)||!!db.prepare("SELECT id FROM staff WHERE discordId=?").get(user.id)}}

app.get("/auth/discord",(req,res)=>{
 const {DISCORD_CLIENT_ID,DISCORD_REDIRECT_URI}=process.env;
 if(!DISCORD_CLIENT_ID||!DISCORD_REDIRECT_URI)return res.status(503).send("Discord OAuth is not configured. Set DISCORD_CLIENT_ID and DISCORD_REDIRECT_URI in .env.");
 const state=crypto.randomBytes(24).toString("hex");req.session.oauthState=state;
 const params=new URLSearchParams({client_id:DISCORD_CLIENT_ID,redirect_uri:DISCORD_REDIRECT_URI,response_type:"code",scope:"identify",state});
 res.redirect("https://discord.com/oauth2/authorize?"+params.toString());
});
app.get("/auth/discord/callback",async(req,res)=>{
 try{
  if(!req.query.code||!req.query.state||req.query.state!==req.session.oauthState)return res.status(400).send("Invalid OAuth state. Please try signing in again.");
  delete req.session.oauthState;
  const tokenRes=await fetch("https://discord.com/api/oauth2/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:process.env.DISCORD_CLIENT_ID,client_secret:process.env.DISCORD_CLIENT_SECRET,grant_type:"authorization_code",code:req.query.code,redirect_uri:process.env.DISCORD_REDIRECT_URI})});
  const token=await tokenRes.json();if(!tokenRes.ok)throw new Error(token.error_description||"Discord token exchange failed");
  const userRes=await fetch("https://discord.com/api/users/@me",{headers:{Authorization:`Bearer ${token.access_token}`}});
  const user=await userRes.json();if(!userRes.ok)throw new Error("Could not retrieve Discord account");
  req.session.user={id:user.id,username:user.global_name||user.username,avatar:user.avatar};
  res.redirect("/#memberArea");
 }catch(e){console.error(e);res.status(500).send("Discord sign-in failed. Return to the website and try again.");}
});
app.post("/auth/logout",(req,res)=>req.session.destroy(()=>res.json({ok:true})));
app.get("/api/me",(req,res)=>res.json({user:req.session.user?safeUser(req.session.user):null}));

app.post("/api/applications",(req,res)=>{
 const {rpName,discordUsername,department,reason}=req.body||{};
 if(!validText(rpName,80)||!validText(discordUsername,80)||!validText(department,120)||!validText(reason,1500))return res.status(400).json({error:"Complete all fields. Please keep each answer within the allowed length."});
 const result=db.prepare("INSERT INTO applications(rpName,discordUsername,department,reason) VALUES(?,?,?,?)").run(rpName.trim(),discordUsername.trim(),department.trim(),reason.trim());
 res.status(201).json({ok:true,id:result.lastInsertRowid});
});
app.get("/api/announcements",(req,res)=>res.json({items:db.prepare("SELECT id,title,category,body,createdAt FROM announcements ORDER BY id DESC LIMIT 30").all()}));
app.get("/api/staff",(req,res)=>res.json({items:db.prepare("SELECT id,discordId,displayName,position,department FROM staff ORDER BY department,displayName").all()}));
app.get("/api/admin/applications",adminOnly,(req,res)=>res.json({items:db.prepare("SELECT * FROM applications ORDER BY id DESC LIMIT 200").all()}));
app.patch("/api/admin/applications/:id",adminOnly,(req,res)=>{
 const {status}=req.body||{};if(!["Pending","Approved","Denied"].includes(status))return res.status(400).json({error:"Invalid application status."});
 const result=db.prepare("UPDATE applications SET status=?,reviewedBy=? WHERE id=?").run(status,req.session.user.id,req.params.id);
 if(!result.changes)return res.status(404).json({error:"Application not found."});res.json({ok:true});
});
app.post("/api/admin/staff",adminOnly,(req,res)=>{
 const {discordId,displayName,position,department}=req.body||{};
 if(!/^\d{17,20}$/.test(String(discordId||""))||!validText(displayName,80)||!validText(position,80)||!validText(department,120))return res.status(400).json({error:"Enter a valid Discord ID and complete all staff fields."});
 try{const result=db.prepare("INSERT INTO staff(discordId,displayName,position,department) VALUES(?,?,?,?) ON CONFLICT(discordId) DO UPDATE SET displayName=excluded.displayName,position=excluded.position,department=excluded.department").run(String(discordId),displayName.trim(),position.trim(),department.trim());res.status(201).json({ok:true,id:result.lastInsertRowid});}
 catch(e){res.status(500).json({error:"Could not save staff member."})}
});
app.delete("/api/admin/staff/:id",adminOnly,(req,res)=>{const r=db.prepare("DELETE FROM staff WHERE id=?").run(req.params.id);if(!r.changes)return res.status(404).json({error:"Staff member not found."});res.json({ok:true})});
app.post("/api/admin/announcements",adminOnly,(req,res)=>{
 const {title,category,body}=req.body||{};if(!validText(title,140)||!validText(category,60)||!validText(body,2000))return res.status(400).json({error:"Complete all announcement fields."});
 const r=db.prepare("INSERT INTO announcements(title,category,body,authorId) VALUES(?,?,?,?)").run(title.trim(),category.trim(),body.trim(),req.session.user.id);res.status(201).json({ok:true,id:r.lastInsertRowid});
});
app.delete("/api/admin/announcements/:id",adminOnly,(req,res)=>{const r=db.prepare("DELETE FROM announcements WHERE id=?").run(req.params.id);if(!r.changes)return res.status(404).json({error:"Announcement not found."});res.json({ok:true})});
app.get("*",(req,res)=>res.sendFile(path.join(__dirname,"public","index.html")));
app.listen(PORT,()=>console.log(`DOJ:RP website running at http://localhost:${PORT}`));
