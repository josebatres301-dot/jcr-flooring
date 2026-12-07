import { useState, useEffect, useRef, useMemo } from "react";
import { db, storage } from "./firebase";
import {
  collection, doc, getDocs, getDoc,
  setDoc, deleteDoc, updateDoc,
  onSnapshot, writeBatch,
} from "firebase/firestore";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { resolveItem as resolveLineItem, resolveAll, invoiceTotal, itemScope, deriveSideLabels } from "./invoiceMath";

function useWindowWidth() {
  const [w, setW] = useState(typeof window !== "undefined" ? window.innerWidth : 430);
  useEffect(() => {
    const h = () => setW(window.innerWidth);
    window.addEventListener("resize", h);
    return () => window.removeEventListener("resize", h);
  }, []);
  return w;
}

// ─── CONSTANTS ───────────────────────────────────────────────────────────────

const APP_PASSWORD = "@Martian301";

const INIT_BUILDERS = [
  { id:"bryan",   name:"Bryan",          company:"Bryan Lagaly",        email:"bills4blh@gmail.com",         prefix:"BL",  lastNum:2176, color:"#3b82f6" },
  { id:"maple",   name:"Maple",          company:"Bridger on Maple LLC", email:"Mason@bridgercos.com",        prefix:"M",   lastNum:1135, color:"#10b981" },
  { id:"isaiah",  name:"Isaiah",         company:"Isaiah Ast",           email:"jill@solutionsofwichita.com", prefix:"IA",  lastNum:3103, color:"#8b5cf6" },
  { id:"mike",    name:"Mike",           company:"Mike Hampton",         email:"hamptonrenthomes@gmail.com",  prefix:"MH",  lastNum:1133, color:"#f59e0b" },
  { id:"dustin",  name:"Dustin",         company:"MPK Investments LLC",  email:"evansdustin@att.net",         prefix:"MPK", lastNum:6018, color:"#06b6d4" },
  { id:"kolby",   name:"Kolby",          company:"Kolby Kruse",          email:"hannah@kratosindustries.com", prefix:"KK",  lastNum:21,   color:"#ef4444" },
  { id:"maize",   name:"Bridger Maize",  company:"Bridger Maize LLC",    email:"Mason@bridgercos.com",        prefix:"MZ",  lastNum:21,   color:"#f97316" },
  { id:"central", name:"Bridger Central",company:"Bridger on Central",   email:"Mason@bridgercos.com",        prefix:"BC",  lastNum:2,    color:"#64748b" },
];

const BUILDER_COLORS = ["#3b82f6","#10b981","#8b5cf6","#f59e0b","#06b6d4","#ef4444","#f97316","#64748b","#ec4899","#14b8a6","#a855f7","#84cc16"];

const DEFAULT_CATEGORIES = [
  { id:"cat_lvp",       name:"LVP Install",  color:"#3b82f6", order:1, defaults:{ inputType:"quantity",     unit:"SF",  multiplyByUnits:true,  priceInDescription:true,  descTemplate:"{qty} SQ FT @ {price}/SF" }},
  { id:"cat_tile",      name:"Tile",          color:"#8b5cf6", order:2, defaults:{ inputType:"fixed",        unit:"job", multiplyByUnits:true,  priceInDescription:false, descTemplate:"" }},
  { id:"cat_trim",      name:"Trim",          color:"#10b981", order:3, defaults:{ inputType:"quantity",     unit:"LF",  multiplyByUnits:true,  priceInDescription:false, descTemplate:"{qty} Linear Feet" }},
  { id:"cat_materials", name:"Materials",     color:"#f59e0b", order:4, defaults:{ inputType:"manual_price", unit:"job", multiplyByUnits:false, priceInDescription:false, descTemplate:"Materials" }},
  { id:"cat_other",     name:"Other",         color:"#64748b", order:5, defaults:{ inputType:"fixed",        unit:"job", multiplyByUnits:false, priceInDescription:false, descTemplate:"" }},
];

const LINE_ITEM_PRESETS = [
  { desc:"LVP Install — Slab",        item:"LVP Install",  inputType:"quantity",     unit:"SF",  price:1.15,   priceInDescription:true,  descTemplate:"{qty} SQ FT on Slab @ {price}/SF",     multiplyByUnits:true,  categoryId:"cat_lvp"       },
  { desc:"LVP Install — Subfloor",    item:"LVP Install",  inputType:"quantity",     unit:"SF",  price:1.75,   priceInDescription:true,  descTemplate:"{qty} SQ FT on Subfloor @ {price}/SF", multiplyByUnits:true,  categoryId:"cat_lvp"       },
  { desc:"Tile — Kitchen",            item:"Tile",          inputType:"quantity",     unit:"SF",  price:10.00,  priceInDescription:false, descTemplate:"{qty} SQFT Kitchen",                    multiplyByUnits:true,  categoryId:"cat_tile"      },
  { desc:"Tile — Backsplash Small",   item:"Tile",          inputType:"fixed",        unit:"job", price:50.00,  priceInDescription:false, descTemplate:"1 Small Backsplash",                    multiplyByUnits:true,  categoryId:"cat_tile"      },
  { desc:"Tile — Backsplash Med",     item:"Tile",          inputType:"fixed",        unit:"job", price:75.00,  priceInDescription:false, descTemplate:"1 Medium Backsplash",                   multiplyByUnits:true,  categoryId:"cat_tile"      },
  { desc:"Tile — Backsplash Large",   item:"Tile",          inputType:"fixed",        unit:"job", price:100.00, priceInDescription:false, descTemplate:"1 Large Backsplash",                    multiplyByUnits:true,  categoryId:"cat_tile"      },
  { desc:"Tile — Lg + Sm Backsplash", item:"Tile",          inputType:"fixed",        unit:"job", price:150.00, priceInDescription:false, descTemplate:"1 Large, 1 Small Backsplash",           multiplyByUnits:true,  categoryId:"cat_tile"      },
  { desc:"Quarter Round / Trim",      item:"Quarter Round", inputType:"quantity",     unit:"LF",  price:1.00,   priceInDescription:false, descTemplate:"{qty} Linear Feet",                     multiplyByUnits:true,  categoryId:"cat_trim"      },
  { desc:"Trip Fee",                  item:"Other",         inputType:"fixed",        unit:"job", price:100.00, priceInDescription:false, descTemplate:"Trip Fee",                              multiplyByUnits:false, categoryId:"cat_other"     },
  { desc:"Concrete Drill/Prep",       item:"Other",         inputType:"fixed",        unit:"job", price:0.00,   priceInDescription:false, descTemplate:"Concrete Drill/Prep",                   multiplyByUnits:false, categoryId:"cat_other"     },
  { desc:"Materials Cost",            item:"Materials",     inputType:"manual_price", unit:"job", price:0.00,   priceInDescription:false, descTemplate:"Materials",                             multiplyByUnits:false, categoryId:"cat_materials" },
];

const INIT_ACTIVE = [
  // Bryan — active
  { id:1,  builder:"bryan",   invoiceNum:"BL2174", address:"1209/11 SE 10th St", city:"Newton, KS 67114",    jobType:"duplex", amount:2700.00, date:"3/31/26", lineItems:[], notes:"" },
  { id:2,  builder:"bryan",   invoiceNum:"BL2175", address:"1215/17 SE 10th St", city:"Newton, KS 67114",    jobType:"duplex", amount:2700.00, date:"3/31/26", lineItems:[], notes:"" },
  { id:3,  builder:"bryan",   invoiceNum:"BL2176", address:"1221/23 SE 10th St", city:"Newton, KS 67114",    jobType:"duplex", amount:2700.00, date:"4/16/26", lineItems:[], notes:"" },
  // Maple — active
  { id:4,  builder:"maple",   invoiceNum:"M1135",  address:"2405/2407 Taiga St",  city:"Goddard, KS 67052",  jobType:"duplex", amount:3300.00, date:"4/3/26",  lineItems:[], notes:"" },
  // Isaiah — active
  { id:5,  builder:"isaiah",  invoiceNum:"IA3101", address:"9369/71 E Wassall Ct",city:"Wichita, KS 67210",  jobType:"duplex", amount:4180.51, date:"3/25/26", lineItems:[], notes:"" },
  { id:6,  builder:"isaiah",  invoiceNum:"IA3102", address:"2113/15 N Reece St",  city:"Colwich, KS 67030",  jobType:"duplex", amount:3200.00, date:"3/29/26", lineItems:[], notes:"" },
  { id:7,  builder:"isaiah",  invoiceNum:"IA3103", address:"2119/21 N Reece St",  city:"Colwich, KS 67030",  jobType:"duplex", amount:3245.00, date:"4/7/26",  lineItems:[], notes:"" },
  // Kolby — active
  { id:8,  builder:"kolby",   invoiceNum:"KK019",  address:"17012/14 W Lawson Cir",city:"Wichita, KS 67052", jobType:"duplex", amount:2400.00, date:"3/19/26", lineItems:[], notes:"" },
  { id:9,  builder:"kolby",   invoiceNum:"KK020",  address:"17006/08 W Lawson Cir",city:"Wichita, KS 67052", jobType:"duplex", amount:2400.00, date:"3/27/26", lineItems:[], notes:"" },
  { id:10, builder:"kolby",   invoiceNum:"KK021",  address:"16901/03 W Lawson Cir",city:"Wichita, KS 67052", jobType:"duplex", amount:2400.00, date:"4/16/26", lineItems:[], notes:"" },
  // Bridger Maize — active
  { id:11, builder:"maize",   invoiceNum:"MZ021",  address:"12170/72 Rosemary St", city:"Maize, KS 67026",   jobType:"duplex", amount:3300.00, date:"4/3/26",  lineItems:[], notes:"" },
  // Bridger Central — active
  { id:12, builder:"central", invoiceNum:"BC002",  address:"707 N Rainbow Lake St 100/200",city:"Wichita, KS 67235",jobType:"duplex",amount:3300.00,date:"4/16/26",lineItems:[],notes:"" },
];

const INIT_PAID = [
  // Bryan
  { id:101, builder:"bryan",   invoiceNum:"BL2164",  address:"600 Long Path Ct",         city:"Goddard, KS 67052",   amount:1650.00, dateInvoiced:"1/18/26", datePaid:"2/15/26" },
  { id:102, builder:"bryan",   invoiceNum:"BL2165",  address:"596 Long Path Ct",         city:"Goddard, KS 67052",   amount:1600.00, dateInvoiced:"1/18/26", datePaid:"2/15/26" },
  { id:103, builder:"bryan",   invoiceNum:"BL2166",  address:"604 Long Path Ct",         city:"Goddard, KS 67052",   amount:1600.00, dateInvoiced:"1/23/26", datePaid:"2/15/26" },
  { id:104, builder:"bryan",   invoiceNum:"BL2167",  address:"608 Long Path Ct",         city:"Goddard, KS 67052",   amount:1600.00, dateInvoiced:"2/7/26",  datePaid:"3/28/26" },
  { id:105, builder:"bryan",   invoiceNum:"BL2168",  address:"612 Long Path Ct",         city:"Goddard, KS 67052",   amount:1600.00, dateInvoiced:"2/13/26", datePaid:"3/28/26" },
  { id:106, builder:"bryan",   invoiceNum:"BL2169",  address:"1114/16 SE 10th St",       city:"Newton, KS 67114",    amount:2700.00, dateInvoiced:"2/25/26", datePaid:"3/28/26" },
  { id:107, builder:"bryan",   invoiceNum:"BL2170",  address:"1120/22 SE 10th St",       city:"Newton, KS 67114",    amount:2700.00, dateInvoiced:"3/7/26",  datePaid:"4/21/26" },
  { id:108, builder:"bryan",   invoiceNum:"BL2171",  address:"1202/04 SE 10th St",       city:"Newton, KS 67114",    amount:2700.00, dateInvoiced:"3/7/26",  datePaid:"4/21/26" },
  { id:109, builder:"bryan",   invoiceNum:"BL2172",  address:"1218/20 SE 10th St",       city:"Newton, KS 67114",    amount:2700.00, dateInvoiced:"3/7/26",  datePaid:"4/21/26" },
  { id:110, builder:"bryan",   invoiceNum:"BL2173",  address:"1203/05 SE 10th St",       city:"Newton, KS 67114",    amount:2700.00, dateInvoiced:"3/19/26", datePaid:"4/21/26" },
  // Bridger Central
  { id:111, builder:"central", invoiceNum:"BC001",   address:"703-100/200 Rainbow Lake St",city:"Wichita, KS 67235", amount:3300.00, dateInvoiced:"3/14/26", datePaid:"4/6/26"  },
  // Isaiah
  { id:112, builder:"isaiah",  invoiceNum:"IA3098",  address:"5222/24 S Chase Ave",      city:"Wichita, KS 67217",   amount:4579.49, dateInvoiced:"1/5/26",  datePaid:"2/10/26" },
  { id:113, builder:"isaiah",  invoiceNum:"IA3099",  address:"9339/41 E Wassall Ct",     city:"Wichita, KS 67210",   amount:3832.85, dateInvoiced:"1/13/26", datePaid:"2/10/26" },
  { id:114, builder:"isaiah",  invoiceNum:"IA3100",  address:"9345/47 E Wassall Ct",     city:"Wichita, KS 67210",   amount:4254.82, dateInvoiced:"2/7/26",  datePaid:"3/20/26" },
  // Kolby
  { id:115, builder:"kolby",   invoiceNum:"KK009",   address:"17142/44 W Lawson Cir",    city:"Goddard, KS 67052",   amount:2400.00, dateInvoiced:"1/5/26",  datePaid:"2/1/26"  },
  { id:116, builder:"kolby",   invoiceNum:"KK010",   address:"17136/38 W Lawson Cir",    city:"Goddard, KS 67052",   amount:2300.00, dateInvoiced:"1/5/26",  datePaid:"2/1/26"  },
  { id:117, builder:"kolby",   invoiceNum:"KK011",   address:"5308 W Rolly St 100/200",  city:"Wichita, KS 67215",   amount:2500.00, dateInvoiced:"1/18/26", datePaid:"2/15/26" },
  { id:118, builder:"kolby",   invoiceNum:"KK012",   address:"17154/56 W Lawson Cir",    city:"Wichita, KS 67052",   amount:2400.00, dateInvoiced:"2/4/26",  datePaid:"3/1/26"  },
  { id:119, builder:"kolby",   invoiceNum:"KK013",   address:"17124/26 W Lawson Cir",    city:"Wichita, KS 67052",   amount:2400.00, dateInvoiced:"2/7/26",  datePaid:"3/1/26"  },
  { id:120, builder:"kolby",   invoiceNum:"KK014",   address:"17145/47 W Lawson Cir",    city:"Wichita, KS 67052",   amount:2400.00, dateInvoiced:"2/13/26", datePaid:"3/15/26" },
  { id:121, builder:"kolby",   invoiceNum:"KK015",   address:"17139/41 W Lawson Cir",    city:"Wichita, KS 67052",   amount:2400.00, dateInvoiced:"2/17/26", datePaid:"3/15/26" },
  { id:122, builder:"kolby",   invoiceNum:"KK016",   address:"17133/35 W Lawson Cir",    city:"Wichita, KS 67052",   amount:2400.00, dateInvoiced:"3/3/26",  datePaid:"4/6/26"  },
  { id:123, builder:"kolby",   invoiceNum:"KK017",   address:"17018/20 W Lawson Cir",    city:"Wichita, KS 67052",   amount:2400.00, dateInvoiced:"3/3/26",  datePaid:"4/6/26"  },
  { id:124, builder:"kolby",   invoiceNum:"KK018",   address:"17127/29 W Lawson Cir",    city:"Wichita, KS 67052",   amount:2400.00, dateInvoiced:"3/13/26", datePaid:"4/6/26"  },
  // Maple
  { id:125, builder:"maple",   invoiceNum:"M1129",   address:"2138/40 W Elk Ridge Ave",  city:"Goddard, KS 67052",   amount:3300.00, dateInvoiced:"1/14/26", datePaid:"2/15/26" },
  { id:126, builder:"maple",   invoiceNum:"M1130",   address:"2144/46 W Elk Ridge Ave",  city:"Goddard, KS 67052",   amount:3500.00, dateInvoiced:"1/18/26", datePaid:"2/15/26" },
  { id:127, builder:"maple",   invoiceNum:"M1131",   address:"2400 W Elk Ridge Ave",     city:"Goddard, KS 67052",   amount:3650.00, dateInvoiced:"1/20/26", datePaid:"2/15/26" },
  { id:128, builder:"maple",   invoiceNum:"M1132",   address:"2150/52 W Elk Ridge Ave",  city:"Goddard, KS 67052",   amount:3300.00, dateInvoiced:"1/29/26", datePaid:"2/28/26" },
  { id:129, builder:"maple",   invoiceNum:"M1133",   address:"2156/58 W Elk Ridge Ave",  city:"Goddard, KS 67052",   amount:3500.00, dateInvoiced:"2/13/26", datePaid:"3/15/26" },
  { id:130, builder:"maple",   invoiceNum:"M1134",   address:"2411/2414 Taiga St",       city:"Goddard, KS 67052",   amount:3500.00, dateInvoiced:"3/11/26", datePaid:"4/21/26" },
  // Mike
  { id:131, builder:"mike",    invoiceNum:"MH1132",  address:"12711/13 N Cowboy St",     city:"Wichita, KS 67235",   amount:2500.00, dateInvoiced:"1/23/26", datePaid:"3/1/26"  },
  { id:132, builder:"mike",    invoiceNum:"MH1133",  address:"12705/07 N Cowboy St",     city:"Wichita, KS 67235",   amount:2500.00, dateInvoiced:"1/23/26", datePaid:"3/20/26" },
  // Dustin
  { id:133, builder:"dustin",  invoiceNum:"MPK6012", address:"16814/16 W Lawson St",     city:"Goddard, KS 67052",   amount:2700.00, dateInvoiced:"1/5/26",  datePaid:"2/1/26"  },
  { id:134, builder:"dustin",  invoiceNum:"MPK6013", address:"16808/10 W Lawson St",     city:"Goddard, KS 67052",   amount:2700.00, dateInvoiced:"1/30/26", datePaid:"3/1/26"  },
  { id:135, builder:"dustin",  invoiceNum:"MPK6014", address:"16802/04 W Lawson St",     city:"Goddard, KS 67052",   amount:2600.00, dateInvoiced:"2/7/26",  datePaid:"3/28/26" },
  { id:136, builder:"dustin",  invoiceNum:"MPK6015", address:"1932 S Mosley",            city:"Wichita, KS 67211",   amount:1875.00, dateInvoiced:"3/3/26",  datePaid:"4/6/26"  },
  { id:137, builder:"dustin",  invoiceNum:"MPK6016", address:"1126 W 6th Ave",           city:"El Dorado, KS 67042", amount:3050.00, dateInvoiced:"3/28/26", datePaid:"4/21/26" },
  { id:138, builder:"dustin",  invoiceNum:"MPK6017", address:"1128 W 6th Ave",           city:"El Dorado, KS 67042", amount:3050.00, dateInvoiced:"3/28/26", datePaid:"4/21/26" },
  { id:139, builder:"dustin",  invoiceNum:"MPK6018", address:"1204 W 6th Ave",           city:"El Dorado, KS 67042", amount:1575.00, dateInvoiced:"3/28/26", datePaid:"4/21/26" },
  // Bridger Maize
  { id:140, builder:"maize",   invoiceNum:"MZ010",   address:"12171/73 Northstar St",    city:"Maize, KS 67026",     amount:3300.00, dateInvoiced:"2/7/26",  datePaid:"3/15/26" },
  { id:141, builder:"maize",   invoiceNum:"MZ011",   address:"3669/71 N Azalea St",      city:"Maize, KS 67223",     amount:3300.00, dateInvoiced:"2/7/26",  datePaid:"3/15/26" },
  { id:142, builder:"maize",   invoiceNum:"MZ012",   address:"12195/97 Northstar St",    city:"Maize, KS 67026",     amount:3200.00, dateInvoiced:"2/13/26", datePaid:"3/15/26" },
  { id:143, builder:"maize",   invoiceNum:"MZ013",   address:"12244/46 Northstar St",    city:"Maize, KS 67026",     amount:3200.00, dateInvoiced:"2/19/26", datePaid:"3/15/26" },
  { id:144, builder:"maize",   invoiceNum:"MZ014",   address:"12219/21 Northstar St",    city:"Maize, KS 67026",     amount:3300.00, dateInvoiced:"2/19/26", datePaid:"3/15/26" },
  { id:145, builder:"maize",   invoiceNum:"MZ015",   address:"12267/69 Northstar St",    city:"Maize, KS 67026",     amount:3300.00, dateInvoiced:"2/25/26", datePaid:"3/28/26" },
  { id:146, builder:"maize",   invoiceNum:"MZ016",   address:"12268/70 Rosemary St",     city:"Maize, KS 67026",     amount:3300.00, dateInvoiced:"3/11/26", datePaid:"4/6/26"  },
  { id:147, builder:"maize",   invoiceNum:"MZ017",   address:"12218/20 Rosemary St",     city:"Maize, KS 67026",     amount:3300.00, dateInvoiced:"3/13/26", datePaid:"4/6/26"  },
  { id:148, builder:"maize",   invoiceNum:"MZ018",   address:"3631/33 N Azalea St",      city:"Maize, KS 67223",     amount:3300.00, dateInvoiced:"3/19/26", datePaid:"4/21/26" },
  { id:149, builder:"maize",   invoiceNum:"MZ019",   address:"12194/96 Rosemary St",     city:"Maize, KS 67026",     amount:3200.00, dateInvoiced:"3/27/26", datePaid:"4/21/26" },
  { id:150, builder:"maize",   invoiceNum:"MZ020",   address:"12242/44 Rosemary St",     city:"Maize, KS 67026",     amount:2800.00, dateInvoiced:"3/27/26", datePaid:"4/21/26" },
];

// ─── HELPERS ─────────────────────────────────────────────────────────────────

const fmt       = n => "$" + Number(n).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const todayStr  = () => { const d=new Date(); return `${d.getMonth()+1}/${d.getDate()}/${String(d.getFullYear()).slice(2)}`; };
const nextNum   = (b,nums) => `${b.prefix}${String(nums[b.id]+1).padStart(3,"0")}`;
const ageDays   = dateStr => { const [m,d,y]=dateStr.split("/"); const then=new Date(`20${y}`,m-1,d); return Math.floor((Date.now()-then)/(86400000)); };
const itemFromPreset = (p,pm={}) => ({ id:Date.now()+Math.random(), desc:p.desc, item:p.item, unit:p.unit, qty:"", price:pm[p.desc]??p.price, inputType:p.inputType||"quantity", descTemplate:p.descTemplate||"", multiplyByUnits:p.multiplyByUnits??true, categoryId:p.categoryId||"cat_other", priceOverridden:false, forceQty1:false });
// Starter line: first item from the live list in Settings (falls back to the built-in list while it loads).
const blankItem = (pm={},presets=LINE_ITEM_PRESETS) => itemFromPreset(presets[0]||LINE_ITEM_PRESETS[0],pm);
const blankCustomItem = () => ({ id:Date.now()+Math.random(), isCustom:true, desc:"", item:"Other", unit:"job", qty:"1", price:"0", inputType:"quantity", multiplyByUnits:false, priceOverridden:false, categoryId:"cat_other" });

// Strip functions and File objects before writing to Firestore
const serializeInvoice = inv => {
  const { receipts, ...rest } = inv;
  const receiptUrls = (receipts||[]).filter(r=>!r.uploading&&!r.error).map(r=>r.url);
  // Firestore rejects `undefined` values, so drop any that rode along on a line item.
  const noUndef = o => Object.fromEntries(Object.entries(o).filter(([,v]) => v !== undefined));
  return { ...noUndef(rest), receiptUrls, lineItems:(inv.lineItems||[]).map(({ autoDetail, rows, ...item }) => noUndef(item)) };
};

// ─── STYLES ──────────────────────────────────────────────────────────────────

const S = {
  app:  { fontFamily:"'DM Sans',sans-serif", background:"#0a0c12", minHeight:"100vh", display:"flex", justifyContent:"center" },
  wrap: { width:"100%", maxWidth:430, minHeight:"100vh", background:"#0a0c12", position:"relative", paddingBottom:100 },
  hdr:  { padding:"52px 20px 20px", background:"linear-gradient(160deg,#111525 0%,#0a0c12 100%)" },
  eye:  { fontSize:10, fontWeight:700, color:"#f0b429", letterSpacing:"0.18em", marginBottom:6 },
  ttl:  { fontSize:26, fontWeight:700, color:"#fff", letterSpacing:"-0.02em" },
  card: { background:"#12151f", borderRadius:14, border:"1px solid #1c2035", marginBottom:10 },
  cp:   { padding:"14px 16px" },
  lbl:  { fontSize:10, fontWeight:700, color:"#4a5170", letterSpacing:"0.1em", marginBottom:6 },
  inp:  { width:"100%", background:"#0a0c12", border:"1px solid #1c2035", borderRadius:10, padding:"10px 12px", color:"#e8eaf0", fontSize:14, outline:"none", boxSizing:"border-box" },
  sel:  { width:"100%", background:"#0a0c12", border:"1px solid #1c2035", borderRadius:10, padding:"10px 12px", color:"#e8eaf0", fontSize:14, outline:"none", cursor:"pointer", boxSizing:"border-box" },
  btnP: { width:"100%", padding:15, background:"#f0b429", color:"#0a0c12", borderRadius:12, border:"none", fontSize:15, fontWeight:700, cursor:"pointer" },
  btnS: { width:"100%", padding:13, background:"#12151f", color:"#9ca3bc", borderRadius:12, border:"1px solid #1c2035", fontSize:14, fontWeight:600, cursor:"pointer" },
  btnBk:{ background:"none", border:"none", color:"#4a5170", fontSize:13, cursor:"pointer", padding:0, marginBottom:16 },
  div:  { height:1, background:"#1c2035", margin:"10px 0" },
  tag:  (c,bg) => ({ fontSize:10, fontWeight:700, color:c, background:bg, padding:"3px 8px", borderRadius:100, border:`1px solid ${c}33` }),
};

// ─── NAV ICONS ───────────────────────────────────────────────────────────────

function NavIcon({ id, active }) {
  const c = active ? "#f0b429" : "#3a3f55";
  const icons = {
    home:    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>,
    create:  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>,
    tracker: <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>,
    history: <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>,
    settings:<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>,
    contractors:<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87"/><path d="M16 3.13a4 4 0 010 7.75"/></svg>,
  };
  return icons[id]||null;
}

function BottomNav({ screen, setScreen }) {
  const _w = useWindowWidth();
  const _isTablet = _w >= 768;
  const _isDesktop = _w >= 1024;
  if (_isDesktop) return null;
  const tabs = [
    {id:"home",        scr:"home",         label:"Home"},
    {id:"create",      scr:"c1",           label:"Invoice"},
    {id:"tracker",     scr:"tracker",      label:"Tracker"},
    {id:"history",     scr:"history",      label:"Finance"},
    {id:"contractors", scr:"contractors",  label:"Workers"},
    {id:"settings",    scr:"settings",     label:"Settings"},
  ];
  const inCreate = ["c1","c2","c3","preview"].includes(screen);
  return (
    <div style={{position:"fixed",bottom:0,left:"50%",transform:"translateX(-50%)",width:"100%",maxWidth:_isDesktop?900:_isTablet?"100%":430,background:"#0e1118",borderTop:"1px solid #1c2035",display:"flex",zIndex:100,paddingBottom:"env(safe-area-inset-bottom)"}}>
      {tabs.map(t=>{
        const active = screen===t.scr||(t.id==="create"&&inCreate);
        return (
          <button key={t.id} onClick={()=>setScreen(t.scr)} style={{flex:1,padding:"20px 0 16px",background:"none",border:"none",cursor:"pointer",display:"flex",flexDirection:"column",alignItems:"center",gap:4}}>
            <NavIcon id={t.id} active={active}/>
            <span style={{fontSize:11,fontWeight:700,color:active?"#f0b429":"#3a3f55",letterSpacing:"0.05em"}}>{t.label.toUpperCase()}</span>
          </button>
        );
      })}
    </div>
  );
}

// ─── SIDEBAR NAV (desktop only) ──────────────────────────────────────────────

function SidebarNav({ screen, setScreen }) {
  const tabs = [
    {id:"home",        scr:"home",        label:"Home"},
    {id:"create",      scr:"c1",          label:"Invoice"},
    {id:"tracker",     scr:"tracker",     label:"Tracker"},
    {id:"history",     scr:"history",     label:"Finance"},
    {id:"contractors", scr:"contractors", label:"Workers"},
    {id:"settings",    scr:"settings",    label:"Settings"},
  ];
  const inCreate = ["c1","c2","c3","preview"].includes(screen);
  return (
    <div style={{width:200,flexShrink:0,background:"#0e1118",borderRight:"1px solid #1c2035",position:"sticky",top:0,height:"100vh",display:"flex",flexDirection:"column",overflowY:"auto"}}>
      <div style={{padding:"32px 20px 24px"}}>
        <div style={{fontSize:9,fontWeight:700,color:"#f0b429",letterSpacing:"0.18em",marginBottom:4}}>JCR FLOORING LLC</div>
        <div style={{fontSize:11,color:"#4a5170"}}>Dashboard</div>
      </div>
      {tabs.map(t=>{
        const active = screen===t.scr||(t.id==="create"&&inCreate);
        return (
          <button key={t.id} onClick={()=>setScreen(t.scr)} style={{display:"flex",alignItems:"center",gap:12,padding:"12px 20px",background:active?"#f0b42912":"none",border:"none",borderLeft:`3px solid ${active?"#f0b429":"transparent"}`,cursor:"pointer",width:"100%",textAlign:"left"}}>
            <NavIcon id={t.id} active={active}/>
            <span style={{fontSize:13,fontWeight:600,color:active?"#f0b429":"#4a5170"}}>{t.label}</span>
          </button>
        );
      })}
    </div>
  );
}

// ─── LOCK SCREEN ─────────────────────────────────────────────────────────────

function LockScreen({onUnlock}) {
  const [pw,setPw]=useState(""); const [err,setErr]=useState(false); const [show,setShow]=useState(false);
  const go=()=>{if(pw===APP_PASSWORD)onUnlock();else{setErr(true);setPw("");setTimeout(()=>setErr(false),2000);}};
  return (
    <div style={{minHeight:"100vh",background:"#0a0c12",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",padding:32,fontFamily:"'DM Sans',sans-serif"}}>
      <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet"/>
      <div style={{marginBottom:40,textAlign:"center"}}>
        <div style={{width:72,height:72,background:"#f0b42915",borderRadius:20,display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 20px",border:"1px solid #f0b42930"}}>
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#f0b429" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0110 0v4"/></svg>
        </div>
        <div style={{fontSize:11,fontWeight:700,color:"#f0b429",letterSpacing:"0.18em",marginBottom:8}}>JCR FLOORING LLC</div>
        <div style={{fontSize:26,fontWeight:700,color:"#fff",letterSpacing:"-0.02em"}}>Welcome Back</div>
        <div style={{fontSize:13,color:"#4a5170",marginTop:6}}>Enter your password to continue</div>
      </div>
      <div style={{width:"100%",maxWidth:320,display:"flex",flexDirection:"column",gap:12}}>
        <div style={{position:"relative"}}>
          <input type={show?"text":"password"} value={pw} onChange={e=>{setPw(e.target.value);setErr(false);}} onKeyDown={e=>e.key==="Enter"&&go()} placeholder="Password" autoFocus
            style={{width:"100%",background:"#12151f",border:`1px solid ${err?"#ef4444":"#1c2035"}`,borderRadius:14,padding:"16px 48px 16px 18px",color:"#e8eaf0",fontSize:16,outline:"none",boxSizing:"border-box",fontFamily:"inherit"}}/>
          <button onClick={()=>setShow(s=>!s)} style={{position:"absolute",right:14,top:"50%",transform:"translateY(-50%)",background:"none",border:"none",color:"#4a5170",cursor:"pointer",fontSize:18}}>{show?"🙈":"👁"}</button>
        </div>
        {err&&<div style={{color:"#ef4444",fontSize:13,fontWeight:600,textAlign:"center"}}>Incorrect password. Try again.</div>}
        <button onClick={go} style={{width:"100%",padding:16,background:"#f0b429",color:"#0a0c12",borderRadius:14,border:"none",fontSize:15,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>Unlock App</button>
      </div>
    </div>
  );
}

// ─── INVOICE PDF PREVIEW (full design match) ─────────────────────────────────

function InvoiceCard({inv, builder}) {
  if(!inv||!builder) return null;
  const W = "100%";
  const NAVY  = "#0f2d5e";
  const BLUE  = "#1565c0";
  const ACC   = "#2563eb";
  const ACLTT = "#dbeafe";
  const GLT   = "#f8fafc";
  const GMED  = "#e2e8f0";
  const DARK  = "#0f172a";
  const MUTED = "#64748b";

  return (
    <div style={{background:"#fff",borderRadius:4,overflow:"hidden",marginBottom:16,boxShadow:"0 2px 16px rgba(0,0,0,0.18)",width:W}}>

      {/* Top accent line */}
      <div style={{height:4,background:ACC}}/>

      {/* Header */}
      <div style={{background:NAVY,padding:"20px 24px"}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start"}}>
          <div>
            <div style={{fontSize:14,fontWeight:800,color:"#fff",letterSpacing:"0.01em"}}>JCR Flooring LLC</div>
            <div style={{fontSize:11,color:"#93c5fd",marginTop:3}}>Jose Cigarroa</div>
            <div style={{fontSize:11,color:"#93c5fd"}}>3517 N Park Pl · Wichita, KS 67204</div>
          </div>
          <div style={{textAlign:"right"}}>
            <div style={{fontSize:22,fontWeight:800,color:"#fff",letterSpacing:"-0.01em"}}>INVOICE</div>
            <div style={{display:"flex",flexDirection:"column",gap:3,marginTop:6,alignItems:"flex-end"}}>
              <div style={{display:"flex",gap:10,alignItems:"center"}}>
                <span style={{fontSize:9,fontWeight:700,color:"#60a5fa",letterSpacing:"0.1em"}}>INVOICE #</span>
                <span style={{fontSize:12,fontWeight:700,color:"#fff"}}>{inv.invoiceNum}</span>
              </div>
              <div style={{display:"flex",gap:10,alignItems:"center"}}>
                <span style={{fontSize:9,fontWeight:700,color:"#60a5fa",letterSpacing:"0.1em"}}>DATE</span>
                <span style={{fontSize:11,color:"#fff"}}>{inv.date}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Amount banner */}
      <div style={{background:BLUE,padding:"12px 24px"}}>
        <div style={{fontSize:9,fontWeight:700,color:"#93c5fd",letterSpacing:"0.1em",marginBottom:2}}>AMOUNT DUE</div>
        <div style={{fontSize:26,fontWeight:800,color:"#fff",letterSpacing:"-0.02em"}}>{fmt(inv.amount)}</div>
      </div>

      {/* Bill To / Job Site */}
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12,padding:"16px 24px",background:GLT}}>
        <div style={{background:"#fff",borderRadius:8,padding:"10px 12px",border:`1px solid ${GMED}`}}>
          <div style={{fontSize:8,fontWeight:700,color:ACC,letterSpacing:"0.12em",marginBottom:6}}>BILL TO</div>
          <div style={{fontSize:12,fontWeight:700,color:DARK}}>{builder.company}</div>
        </div>
        <div style={{background:"#fff",borderRadius:8,padding:"10px 12px",border:`1px solid ${GMED}`}}>
          <div style={{fontSize:8,fontWeight:700,color:ACC,letterSpacing:"0.12em",marginBottom:6}}>JOB SITE</div>
          <div style={{fontSize:12,fontWeight:700,color:DARK}}>{inv.address.split(" · ")[0]}</div>
          {inv.city&&<div style={{fontSize:10,color:MUTED,marginTop:2}}>{inv.city}</div>}
        </div>
      </div>

      {/* Line items */}
      <div style={{padding:"0 24px 8px"}}>
        {/* Table header */}
        <div style={{display:"grid",gridTemplateColumns:"1.2fr 2.2fr 0.5fr 1fr 1fr",background:NAVY,borderRadius:4,padding:"7px 10px",marginBottom:2,gap:6}}>
          {["ITEMS","DESCRIPTION","QTY","PRICE","AMOUNT"].map((h,i)=>(
            <div key={h} style={{fontSize:8,fontWeight:700,color:"#94a3b8",textAlign:i>=4?"right":"left"}}>{h}</div>
          ))}
        </div>

        {inv.lineItems&&inv.lineItems.length>0 ? inv.lineItems.map((it,i)=>(
          <div key={i} style={{display:"grid",gridTemplateColumns:"1.2fr 2.2fr 0.5fr 1fr 1fr",padding:"8px 10px",background:i%2===0?"#fff":"#f0f7ff",borderBottom:`1px solid ${GMED}`,gap:6,alignItems:"center"}}>
            <div style={{fontSize:10,fontWeight:700,color:DARK}}>{it.itemLabel||it.item||it.desc}</div>
            <div style={{fontSize:10,color:MUTED,lineHeight:1.3}}>{it.detail}</div>
            <div style={{fontSize:10,color:MUTED}}>{it.displayQty}</div>
            <div style={{fontSize:10,color:MUTED}}>{fmt(it.unitPrice??it.price)}</div>
            <div style={{fontSize:10,fontWeight:700,color:DARK,textAlign:"right"}}>{fmt(it.amount)}</div>
          </div>
        )) : (
          <div style={{padding:"16px 10px",textAlign:"center",color:MUTED,fontSize:12}}>No line items</div>
        )}

        {/* Notes */}
        {inv.notes&&(
          <div style={{padding:"10px 10px 0",borderTop:`1px solid ${GMED}`,marginTop:2}}>
            <span style={{fontSize:9,fontWeight:700,color:MUTED,letterSpacing:"0.08em"}}>NOTES: </span>
            <span style={{fontSize:10,color:MUTED}}>{inv.notes}</span>
          </div>
        )}

        {/* Total Due box */}
        <div style={{display:"flex",justifyContent:"flex-end",marginTop:16,marginBottom:8}}>
          <div style={{background:NAVY,borderRadius:6,padding:"10px 16px",display:"flex",gap:32,alignItems:"center",minWidth:220}}>
            <span style={{fontSize:11,fontWeight:700,color:"#fff"}}>TOTAL DUE</span>
            <span style={{fontSize:15,fontWeight:800,color:ACLTT}}>{fmt(inv.amount)}</span>
          </div>
        </div>
      </div>

      {/* Footer */}
      <div style={{background:GLT,borderTop:`2px solid ${ACLTT}`,padding:"12px 24px",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
        <div>
          <div style={{fontSize:10,color:MUTED}}>Thank you for your business. Please remit payment upon receipt.</div>
          <div style={{fontSize:10,color:MUTED,marginTop:2}}>jcrflooringllc@gmail.com · JCR Flooring LLC · Wichita, KS 67204</div>
        </div>
      </div>

      {/* Bottom accent line */}
      <div style={{height:4,background:ACC}}/>
    </div>
  );
}

// ─── CONFIRM MODAL ───────────────────────────────────────────────────────────

function ConfirmModal({title,message,onConfirm,onCancel,confirmLabel="Confirm",danger=false}) {
  return (
    <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",display:"flex",alignItems:"flex-end",justifyContent:"center",zIndex:999,padding:"0 0 20px"}}>
      <div style={{background:"#12151f",borderRadius:20,padding:24,width:"100%",maxWidth:430,border:"1px solid #1c2035"}}>
        <div style={{fontSize:16,fontWeight:700,color:"#e8eaf0",marginBottom:8}}>{title}</div>
        <div style={{fontSize:13,color:"#9ca3bc",marginBottom:20,lineHeight:1.5}}>{message}</div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
          <button onClick={onCancel} style={{padding:13,background:"#1c2035",color:"#9ca3bc",borderRadius:12,border:"none",fontSize:14,fontWeight:600,cursor:"pointer"}}>Cancel</button>
          <button onClick={onConfirm} style={{padding:13,background:danger?"#ef4444":"#f0b429",color:danger?"#fff":"#0a0c12",borderRadius:12,border:"none",fontSize:14,fontWeight:700,cursor:"pointer"}}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

// ─── HOME SCREEN ─────────────────────────────────────────────────────────────

function HomeScreen({builders,invoices,paid,setScreen,setTBld}) {
  const w = useWindowWidth();
  const isTablet = w >= 768;
  const isDesktop = w >= 1024;
  const [expandedBld,setExpandedBld]=useState(null);
  const grand = invoices.reduce((s,i)=>s+i.amount,0);
  const now = new Date();
  const thisMonth = `${now.getMonth()+1}/${now.getFullYear()}`;
  const monthPaid = paid.filter(i=>{ const [m,,y]=i.datePaid.split("/"); return `${m}/20${y}`===`${now.getMonth()+1}/${now.getFullYear()}`; }).reduce((s,i)=>s+i.amount,0);
  const yearPaid  = paid.filter(i=>{ const [,,y]=i.datePaid.split("/"); return `20${y}`===String(now.getFullYear()); }).reduce((s,i)=>s+i.amount,0);
  const overdueCount = invoices.filter(i=>ageDays(i.date)>14).length;

  return (
    <div style={{paddingBottom:16}}>
      <div style={{...S.hdr,paddingBottom:24}}>
        <div style={S.eye}>JCR FLOORING LLC</div>
        <div style={{fontSize:13,color:"#4a5170",marginBottom:8}}>Outstanding Balance</div>
        <div style={{fontSize:48,fontWeight:800,color:"#fff",letterSpacing:"-0.03em",lineHeight:1}}>{fmt(grand)}</div>
        <div style={{fontSize:12,color:"#4a5170",marginTop:6}}>{invoices.length} active · {overdueCount>0&&<span style={{color:"#ef4444",fontWeight:700}}>{overdueCount} overdue</span>}</div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginTop:16}}>
          <div style={{background:"#10b98115",borderRadius:12,padding:"12px 14px",border:"1px solid #10b98130"}}>
            <div style={{fontSize:10,fontWeight:700,color:"#10b981",letterSpacing:"0.1em",marginBottom:4}}>THIS MONTH</div>
            <div style={{fontSize:18,fontWeight:800,color:"#10b981"}}>{fmt(monthPaid)}</div>
            <div style={{fontSize:10,color:"#4a5170",marginTop:2}}>collected</div>
          </div>
          <div style={{background:"#3b82f615",borderRadius:12,padding:"12px 14px",border:"1px solid #3b82f630"}}>
            <div style={{fontSize:10,fontWeight:700,color:"#3b82f6",letterSpacing:"0.1em",marginBottom:4}}>THIS YEAR</div>
            <div style={{fontSize:18,fontWeight:800,color:"#3b82f6"}}>{fmt(yearPaid)}</div>
            <div style={{fontSize:10,color:"#4a5170",marginTop:2}}>collected</div>
          </div>
        </div>
      </div>
      <div style={{padding:"0 16px"}}>
        <div style={{fontSize:10,fontWeight:700,color:"#4a5170",letterSpacing:"0.12em",marginBottom:12}}>BUILDERS</div>
        <div style={{display:"grid",gridTemplateColumns:isDesktop?"1fr 1fr 1fr":isTablet?"1fr 1fr":"1fr",gap:10}}>
        {builders.map(b=>{
          const total=invoices.filter(i=>i.builder===b.id).reduce((s,i)=>s+i.amount,0);
          const cnt=invoices.filter(i=>i.builder===b.id).length;
          const overdue=invoices.filter(i=>i.builder===b.id&&ageDays(i.date)>14).length;
          const expanded=expandedBld===b.id;
          return (
            <div key={b.id}>
              <div style={{...S.card,marginBottom:expanded?0:undefined,cursor:"pointer"}} onClick={()=>setExpandedBld(prev=>prev===b.id?null:b.id)}>
                <div style={{...S.cp,display:"flex",alignItems:"center",justifyContent:"space-between"}}>
                  <div style={{display:"flex",alignItems:"center",gap:12}}>
                    <div style={{width:40,height:40,borderRadius:10,background:b.color+"18",display:"flex",alignItems:"center",justifyContent:"center"}}>
                      <span style={{fontSize:10,fontWeight:800,color:b.color}}>{b.prefix}</span>
                    </div>
                    <div>
                      <div style={{fontSize:14,fontWeight:600,color:"#e8eaf0"}}>{b.name}</div>
                      <div style={{display:"flex",gap:6,marginTop:3,alignItems:"center"}}>
                        <span style={{fontSize:11,color:"#4a5170"}}>{cnt} invoice{cnt!==1?"s":""}</span>
                        {overdue>0&&<span style={{...S.tag("#ef4444","#ef444415")}}>{overdue} overdue</span>}
                      </div>
                    </div>
                  </div>
                  <div style={{display:"flex",alignItems:"center",gap:8}}>
                    <div style={{fontSize:16,fontWeight:700,color:total>0?"#f0b429":"#2a2f45"}}>{fmt(total)}</div>
                    <span style={{fontSize:10,color:"#4a5170"}}>{expanded?"▲":"▼"}</span>
                  </div>
                </div>
              </div>
              {expanded&&(
                <div style={{background:"#12151f",border:"1px solid #1c2035",borderTop:"none",borderRadius:"0 0 12px 12px",padding:"10px 14px",marginBottom:8}}>
                  {invoices.filter(i=>i.builder===b.id).length===0?(
                    <div style={{fontSize:12,color:"#4a5170",textAlign:"center",padding:"8px 0"}}>No outstanding invoices</div>
                  ):invoices.filter(i=>i.builder===b.id).map(inv=>(
                    <div key={inv.id} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"8px 0",borderBottom:"1px solid #1c203550"}}>
                      <div>
                        <div style={{fontSize:13,fontWeight:600,color:"#e8eaf0"}}>{inv.invoiceNum}</div>
                        <div style={{fontSize:11,color:"#4a5170"}}>{(inv.address||"").split(" · ")[0]}</div>
                        <div style={{fontSize:10,color:ageDays(inv.date)>14?"#ef4444":"#4a5170"}}>{inv.date} · {ageDays(inv.date)}d ago</div>
                      </div>
                      <div style={{fontSize:14,fontWeight:700,color:"#f0b429"}}>{fmt(inv.amount)}</div>
                    </div>
                  ))}
                  <button onClick={()=>{setTBld(b.id);setScreen("tracker");}} style={{width:"100%",marginTop:8,padding:"8px",background:"#1c2035",border:"none",color:"#9ca3bc",borderRadius:8,fontSize:11,fontWeight:600,cursor:"pointer"}}>View All in Tracker →</button>
                </div>
              )}
            </div>
          );
        })}
        </div>
      </div>
    </div>
  );
}

// ─── CREATE INVOICE SCREEN ────────────────────────────────────────────────────

function CreateScreen({builders,setScreen,builderNums,floorPlans,prices,toast,duplicateFrom,onInvoiceCreated,onSendInvoice,savedAddresses=[],presets=LINE_ITEM_PRESETS,categories=[]}) {
  // Parse existing address into unit + street for duplicateFrom
  const _parseAddr=addr=>{const main=(addr||"").split(" · ")[0].trim();const sp=main.indexOf(" ");return sp===-1?{unit:"",street:main}:{unit:main.slice(0,sp),street:main.slice(sp+1)};};
  const _initAddr=_parseAddr(duplicateFrom?.address||"");

  const [step,setStep]=useState(1);
  const [bId,setBId]=useState(duplicateFrom?.builder||null);
  const [mode,setMode]=useState("lines");
  const [selPlan,setSelPlan]=useState(null);
  const [excludedPlanItems,setExcludedPlanItems]=useState(new Set());
  const [sideLabelOverride,setSideLabelOverride]=useState(duplicateFrom?.sideLabels||null); // null = name the sides from the address
  const [unitNum,setUnitNum]=useState(_initAddr.unit);
  const [streetName,setStreetName]=useState(_initAddr.street);
  const [streetOpen,setStreetOpen]=useState(false);
  const [city,setCity]=useState(duplicateFrom?.city||"");
  const [jobType,setJobType]=useState(duplicateFrom?.jobType||"duplex");
  const [invDate,setInvDate]=useState(todayStr());
  const [items,setItems]=useState(duplicateFrom?.lineItems?.length>0?duplicateFrom.lineItems.map(i=>({...i,id:Date.now()+Math.random()})):[blankItem(prices,presets)]);
  const [notes,setNotes]=useState(duplicateFrom?.notes||"");
  const [emailMessage,setEmailMessage]=useState("");
  const [receipts,setReceipts]=useState([]);
  const [bundle,setBundle]=useState([]); // [{invoice, builder, builderId, num, formState}]
  const [confirm,setConfirm]=useState(false);
  const [sending,setSending]=useState(false);
  const [pdfUrls,setPdfUrls]=useState({});
  const [pdfErrorIds,setPdfErrorIds]=useState(new Set());
  const pdfObjUrls=useRef([]);

  const builder=builders.find(b=>b.id===bId);
  const plans=(bId&&floorPlans[bId])||[];
  const mult=jobType==="duplex"?2:1;

  // Names for the two sides of a duplex ("Unit 100" / "Unit 200"), used when a line differs per side.
  const sideLabels=sideLabelOverride||deriveSideLabels(unitNum,streetName);
  const mathCtx={presets,mult,sideLabels,categories};
  const resolveItem=i=>resolveLineItem(i,mathCtx);

  // Floor plan rows the user pulled out to customize live in `items` (tagged fromPlanIdx),
  // so the original plan row steps aside for them.
  const customizedPlanIdx=new Set(items.filter(i=>i.fromPlanIdx!=null).map(i=>i.fromPlanIdx));

  const resolvedItems=()=>{
    if(mode==="plan"&&selPlan){
      const base=resolveAll(selPlan.items.filter((i,idx)=>!excludedPlanItems.has(idx)&&!customizedPlanIdx.has(idx)),mathCtx);
      return [...base,...resolveAll(items,mathCtx)];
    }
    return resolveAll(items,mathCtx);
  };

  const total=invoiceTotal(resolvedItems());
  // An untouched starter line (nothing typed yet) gets replaced instead of left behind empty.
  const isUntouched=i=>!i.isCustom&&i.fromPlanIdx==null&&!i.scope&&!i.priceOverridden&&(i.inputType||"quantity")==="quantity"&&!i.qty;
  const addPreset=p=>setItems(prev=>[...prev.filter(i=>!isUntouched(i)),itemFromPreset(p,prices)]);
  // Pull one floor plan row out so it can be edited for this invoice only.
  const customizePlanItem=idx=>{
    const it=selPlan?.items[idx];
    if(!it||customizedPlanIdx.has(idx))return;
    const p=presets.find(p=>p.desc===it.desc)||{};
    setItems(prev=>[...prev.filter(i=>!isUntouched(i)),{...it,id:Date.now()+Math.random(),qty:String(it.qty??""),item:it.item||p.item,descTemplate:it.descTemplate||p.descTemplate||"",multiplyByUnits:it.multiplyByUnits??p.multiplyByUnits??true,priceOverridden:false,forceQty1:false,fromPlanIdx:idx}]);
    setExcludedPlanItems(prev=>{const next=new Set(prev);next.delete(idx);return next;});
  };
  const dropPlanCustomizations=()=>setItems(prev=>prev.filter(i=>i.fromPlanIdx==null));
  // How a line applies to the job: "each" side, once for the "job", or "split" (different per side).
  const setScope=(id,scope)=>setItems(prev=>prev.map(it=>{
    if(it.id!==id)return it;
    const next={...it,scope,forceQty1:false,sideLabel:undefined};
    if(scope==="split"){
      const seed=(it.inputType||"quantity")==="fixed"?(it.count??"1"):(it.qty??"");
      next.sideQty=it.sideQty||{a:String(seed),b:String(seed)};
    }
    return next;
  }));
  const setSideQty=(id,side,v)=>setItems(prev=>prev.map(it=>it.id===id?{...it,sideQty:{...(it.sideQty||{}),[side]:v}}:it));
  const delItem=id=>setItems(items.filter(i=>i.id!==id));
  const updItem=(id,f,v)=>setItems(items.map(it=>{
    if(it.id!==id)return it;
    if(f==="desc"&&!it.isCustom){const p=presets.find(p=>p.desc===v);return p?{...it,desc:v,item:p.item,unit:p.unit,price:prices[p.desc]??p.price,inputType:p.inputType||"quantity",descTemplate:p.descTemplate||"",multiplyByUnits:p.multiplyByUnits??true,categoryId:p.categoryId||"cat_other",qty:"",priceOverridden:false,forceQty1:false,scope:undefined,sideQty:undefined,sideLabel:undefined,count:undefined}:it;}
    if(f==="price")return{...it,price:v,priceOverridden:true};
    if(f==="categoryId"&&it.isCustom){const cat=categories.find(c=>c.id===v);return {...it,categoryId:v,inputType:cat?.defaults?.inputType||"quantity",unit:cat?.defaults?.unit||"job",multiplyByUnits:cat?.defaults?.multiplyByUnits??false,scope:undefined,sideQty:undefined,sideLabel:undefined};}
    return{...it,[f]:v};
  }));

  const generate=()=>{
    const b=builder;
    const sameBIdCount=bundle.filter(x=>x.builderId===b.id).length;
    const newN=(builderNums[b.id]??0)+sameBIdCount+1;
    const invNum=`${b.prefix}${String(newN).padStart(3,"0")}`;
    const ri=resolvedItems();
    const fullAddr=[unitNum.trim(),streetName.trim()].filter(Boolean).join(" ");
    const inv={id:Date.now()+Math.random(),builder:b.id,invoiceNum:invNum,address:fullAddr+(city?" · "+city:""),streetName:streetName.trim(),city,jobType,amount:total,date:invDate,lineItems:ri,notes,receipts,floorPlan:selPlan?.name||null};
    if(ri.some(r=>r.sideLabel))inv.sideLabels=sideLabels;
    setBundle(prev=>[...prev,{invoice:inv,builder:b,builderId:b.id,num:newN,formState:{unitNum,streetName,city,jobType,invDate,items,notes,selPlan,mode,excludedPlanItems,sideLabelOverride}}]);
    setStep(4);
  };

  const reset=()=>{setStep(1);setBId(null);setMode("lines");setSelPlan(null);setExcludedPlanItems(new Set());setSideLabelOverride(null);setUnitNum("");setStreetName("");setCity("");setJobType("duplex");setInvDate(todayStr());setItems([blankItem(prices,presets)]);setNotes("");setEmailMessage("");setReceipts([]);setBundle([]);setConfirm(false);};

  const addAnother=()=>{
    const lastBId=bundle[bundle.length-1]?.builderId||null;
    setBId(lastBId);
    setMode("lines");setSelPlan(null);setExcludedPlanItems(new Set());setSideLabelOverride(null);
    setUnitNum("");setStreetName("");setCity("");
    setJobType("duplex");setInvDate(todayStr());
    setItems([blankItem(prices,presets)]);setNotes("");setReceipts([]);
    setStep(1);
  };

  // Fetch real PDF previews whenever step 4 is active
  useEffect(()=>{
    if(step!==4||bundle.length===0){
      pdfObjUrls.current.forEach(u=>URL.revokeObjectURL(u));
      pdfObjUrls.current=[];
      setPdfUrls({});
      setPdfErrorIds(new Set());
      return;
    }
    pdfObjUrls.current.forEach(u=>URL.revokeObjectURL(u));
    pdfObjUrls.current=[];
    setPdfUrls({});
    setPdfErrorIds(new Set());
    let cancelled=false;
    bundle.forEach(async(item)=>{
      const inv=item.invoice;
      const bld=item.builder;
      const payload={
        invoiceNum:    inv.invoiceNum,
        date:          inv.date||inv.dateInvoiced||'',
        address:       inv.address||'',
        city:          inv.city||'',
        jobType:       inv.jobType||'duplex',
        amount:        inv.amount,
        lineItems:     inv.lineItems||[],
        notes:         inv.notes||'',
        builderName:   bld.name,
        builderCompany:bld.company,
        builderEmail:  bld.email,
      };
      try{
        const r=await fetch('/api/preview-invoice',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
        if(!r.ok)throw new Error('preview failed');
        const blob=await r.blob();
        if(!cancelled){
          const url=URL.createObjectURL(blob);
          pdfObjUrls.current.push(url);
          setPdfUrls(prev=>({...prev,[inv.id]:url}));
        }
      }catch{
        if(!cancelled)setPdfErrorIds(prev=>new Set([...prev,inv.id]));
      }
    });
    return()=>{cancelled=true;};
  },[step,bundle]);// eslint-disable-line react-hooks/exhaustive-deps

  // STEP 4 — Bundle Preview
  if(step===4&&bundle.length>0){
    const mainBuilder=bundle[0].builder;
    const subject=bundle.map(b=>b.invoice.invoiceNum).join(" + ");
    const bundleTotal=bundle.reduce((s,b)=>s+b.invoice.amount,0);

    const handleBackEdit=()=>{
      const last=bundle[bundle.length-1];
      if(last?.formState){
        const fs=last.formState;
        setUnitNum(fs.unitNum);setStreetName(fs.streetName);setCity(fs.city);
        setJobType(fs.jobType);setInvDate(fs.invDate);setItems(fs.items);
        setNotes(fs.notes);setSelPlan(fs.selPlan);setMode(fs.mode);setExcludedPlanItems(fs.excludedPlanItems||new Set());setSideLabelOverride(fs.sideLabelOverride||null);
      }
      setBundle(prev=>prev.slice(0,-1));
      setStep(3);
    };

    return (
      <div style={{paddingBottom:16}}>
        {confirm&&(
          <ConfirmModal
            title={bundle.length===1?`Send Invoice ${subject}?`:`Send ${bundle.length} Invoices?`}
            message={`Email to ${mainBuilder.email}. Subject: ${subject}`}
            confirmLabel="Send"
            onConfirm={async()=>{
              setConfirm(false);setSending(true);
              try {
                await onSendInvoice(bundle.map(b=>b.invoice),mainBuilder,emailMessage);
                for(const item of bundle){
                  await onInvoiceCreated(item.invoice,item.builderId,item.num);
                }
                toast(`✓ ${subject} sent to ${mainBuilder.email}`);
                reset();
              } catch(e){
                toast(`Failed to send — ${e.message}`);
              } finally {setSending(false);}
            }}
            onCancel={()=>setConfirm(false)}
          />
        )}
        <div style={{...S.hdr,paddingBottom:20}}>
          <button style={S.btnBk} onClick={handleBackEdit}>← Back & Edit</button>
          <div style={{fontSize:11,fontWeight:700,color:"#10b981",letterSpacing:"0.15em",marginBottom:6}}>
            {bundle.length===1?"✓ INVOICE READY":`✓ ${bundle.length} INVOICES BUNDLED`}
          </div>
          <div style={S.ttl}>{bundle.length===1?"Preview":"Bundle Preview"}</div>
          {bundle.length>1&&<div style={{fontSize:12,color:"#4a5170",marginTop:4}}>Combined total: {fmt(bundleTotal)}</div>}
        </div>
        <div style={{padding:"0 16px"}}>
          {bundle.map((item,idx)=>(
            <div key={item.invoice.id} style={{position:"relative",marginBottom:12}}>
              {pdfUrls[item.invoice.id]?(
                <iframe
                  src={pdfUrls[item.invoice.id]}
                  title={`Invoice ${item.invoice.invoiceNum}`}
                  style={{width:"100%",aspectRatio:"8.5/11",border:"none",borderRadius:8,display:"block"}}
                />
              ):pdfErrorIds.has(item.invoice.id)?(
                <InvoiceCard inv={item.invoice} builder={item.builder}/>
              ):(
                <div style={{background:"#f8fafc",border:"1px solid #e2e8f0",borderRadius:8,padding:"40px 0",textAlign:"center",color:"#64748b",fontSize:13}}>Loading preview…</div>
              )}
              {bundle.length>1&&(
                <button onClick={()=>setBundle(prev=>prev.filter((_,i)=>i!==idx))} style={{position:"absolute",top:8,right:8,background:"#ef444418",border:"1px solid #ef444430",color:"#ef4444",borderRadius:8,fontSize:11,fontWeight:600,padding:"3px 10px",cursor:"pointer"}}>Remove</button>
              )}
            </div>
          ))}
          {bundle.length>1&&(
            <div style={{...S.card,border:"1px solid #f0b42930",marginBottom:12}}>
              <div style={{...S.cp,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                <div style={{fontSize:13,fontWeight:700,color:"#9ca3bc"}}>BUNDLE TOTAL ({bundle.length} invoices)</div>
                <div style={{fontSize:22,fontWeight:800,color:"#f0b429"}}>{fmt(bundleTotal)}</div>
              </div>
            </div>
          )}
          <div style={S.card}><div style={S.cp}>
            <div style={S.lbl}>EMAIL MESSAGE (optional)</div>
            <div style={{fontSize:10,color:"#4a5170",marginBottom:6}}>Custom text to include in the email body</div>
            <textarea value={emailMessage} onChange={e=>setEmailMessage(e.target.value)} placeholder="e.g. Please review and let me know if you have any questions." rows={3} style={{...S.inp,resize:"vertical",minHeight:60,fontFamily:"inherit"}}/>
          </div></div>
          <button onClick={()=>!sending&&setConfirm(true)} style={{...S.btnP,background:sending?"#0d8a5e":"#10b981",color:"#fff",marginBottom:10,opacity:sending?0.8:1,cursor:sending?"default":"pointer"}}>
            {sending?"Sending…":`📧 Send ${subject} — ${fmt(bundleTotal)}`}
          </button>
          <div style={{fontSize:11,color:"#4a5170",textAlign:"center",marginBottom:12}}>To: {mainBuilder.email}</div>
          <button onClick={addAnother} style={{...S.btnS,marginBottom:10,border:"1px solid #f0b42944",color:"#f0b429"}}>+ Add Another Invoice</button>
          <button onClick={()=>setScreen("tracker")} style={{...S.btnS,marginBottom:10}}>View in Tracker</button>
          <button onClick={reset} style={S.btnS}>Create Another Invoice</button>
        </div>
      </div>
    );
  }

  return (
    <div style={{paddingBottom:16}}>
      <div style={S.hdr}>
        {step>1&&<button style={S.btnBk} onClick={()=>setStep(step-1)}>← Back</button>}
        <div style={S.eye}>NEW INVOICE — STEP {step} OF 3</div>
        <div style={S.ttl}>{step===1?"Select Builder":step===2?"Job Details":"Line Items"}</div>
      </div>
      <div style={{padding:"0 16px"}}>

        {/* STEP 1 */}
        {step===1&&(
          <>
            {bundle.length>0&&(
              <div style={{fontSize:11,color:"#9ca3bc",background:"#f0b42910",border:"1px solid #f0b42930",borderRadius:10,padding:"10px 12px",marginBottom:10}}>
                Adding to a bundle that emails {bundle[0].builder.email}. Only builders with that email can be added; send this bundle first to invoice someone else.
              </div>
            )}
            {builders.map(b=>{const blocked=bundle.length>0&&(b.email||"").trim().toLowerCase()!==(bundle[0].builder.email||"").trim().toLowerCase();return (
              <div key={b.id} onClick={()=>{if(blocked)return;setBId(b.id);setStep(2);}} style={{...S.card,border:`1px solid ${bId===b.id?b.color:"#1c2035"}`,background:bId===b.id?b.color+"12":"#12151f",cursor:blocked?"not-allowed":"pointer",opacity:blocked?0.35:1}}>
                <div style={{...S.cp,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                  <div>
                    <div style={{fontSize:14,fontWeight:600,color:"#e8eaf0"}}>{b.name}</div>
                    <div style={{fontSize:11,color:"#4a5170",marginTop:2}}>{b.company}</div>
                  </div>
                  {bId===b.id&&<span style={{color:b.color,fontSize:18,fontWeight:700}}>✓</span>}
                </div>
              </div>
            );})}
          </>
        )}

        {/* STEP 2 */}
        {step===2&&builder&&(
          <>
            <div style={S.card}><div style={S.cp}>
              <div style={{display:"flex",justifyContent:"space-between"}}>
                <div><div style={S.lbl}>BUILDER</div><div style={{fontSize:14,fontWeight:600,color:"#e8eaf0"}}>{builder.name}</div><div style={{fontSize:11,color:"#4a5170"}}>{builder.company}</div></div>
                <div style={{textAlign:"right"}}><div style={S.lbl}>INVOICE #</div><div style={{fontSize:16,fontWeight:700,color:builder.color,fontFamily:"monospace"}}>{nextNum(builder,builderNums)}</div></div>
              </div>
            </div></div>

            <div style={S.card}><div style={S.cp}>
              <div style={S.lbl}>JOB SITE</div>
              <div style={{marginBottom:8}}>
                <div style={{fontSize:9,fontWeight:700,color:"#4a5170",letterSpacing:"0.1em",marginBottom:4}}>UNIT / BUILDING #</div>
                <input value={unitNum} onChange={e=>setUnitNum(e.target.value)} placeholder="e.g. 2417/19" style={S.inp}/>
              </div>
              <div style={{position:"relative",marginBottom:8}}>
                <div style={{fontSize:9,fontWeight:700,color:"#4a5170",letterSpacing:"0.1em",marginBottom:4}}>STREET NAME</div>
                <input value={streetName} onChange={e=>{setStreetName(e.target.value);setStreetOpen(true);}} onFocus={()=>setStreetOpen(true)} onBlur={()=>setTimeout(()=>setStreetOpen(false),150)} placeholder="e.g. Newton St" style={S.inp}/>
                {streetOpen&&streetName.length>0&&(savedAddresses||[]).filter(s=>s.street.toLowerCase().includes(streetName.toLowerCase())).slice(0,8).length>0&&(
                  <div style={{position:"absolute",top:"100%",left:0,right:0,background:"#12151f",border:"1px solid #1c2035",borderRadius:10,zIndex:50,maxHeight:180,overflowY:"auto",marginTop:2}}>
                    {(savedAddresses||[]).filter(s=>s.street.toLowerCase().includes(streetName.toLowerCase())).slice(0,8).map((s,i,arr)=>(
                      <div key={i} onMouseDown={e=>{e.preventDefault();setStreetName(s.street);setCity(s.city);setStreetOpen(false);}} style={{padding:"10px 14px",cursor:"pointer",borderBottom:i<arr.length-1?"1px solid #1c2035":"none"}}>
                        <div style={{fontSize:13,fontWeight:600,color:"#e8eaf0"}}>{s.street}</div>
                        <div style={{fontSize:11,color:"#4a5170",marginTop:1}}>{s.city}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <div style={{fontSize:9,fontWeight:700,color:"#4a5170",letterSpacing:"0.1em",marginBottom:4}}>CITY, STATE ZIP</div>
                <input value={city} onChange={e=>setCity(e.target.value)} placeholder="e.g. Newton, KS 67114" style={S.inp}/>
              </div>
            </div></div>

            <div style={S.card}><div style={S.cp}>
              <div style={S.lbl}>JOB TYPE</div>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
                {[["duplex","Duplex (×2)","Quantities doubled"],["house","House (×1)","Quantities as entered"]].map(([t,label,sub])=>(
                  <div key={t} onClick={()=>setJobType(t)} style={{padding:"12px",borderRadius:10,border:`1px solid ${jobType===t?"#f0b429":"#1c2035"}`,background:jobType===t?"#f0b42912":"#0a0c12",cursor:"pointer",textAlign:"center"}}>
                    <div style={{fontSize:13,fontWeight:700,color:jobType===t?"#f0b429":"#9ca3bc"}}>{label}</div>
                    <div style={{fontSize:10,color:jobType===t?"#f0b42988":"#4a5170",marginTop:2}}>{sub}</div>
                  </div>
                ))}
              </div>
            </div></div>

            <div style={S.card}><div style={S.cp}>
              <div style={S.lbl}>DATE</div>
              <input value={invDate} onChange={e=>setInvDate(e.target.value)} style={S.inp}/>
            </div></div>

            <div style={S.card}><div style={S.cp}>
              <div style={S.lbl}>INVOICE MODE</div>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
                {[["lines","Line Items Only"],["plan","Use Floor Plan"]].map(([m,label])=>(
                  <div key={m} onClick={()=>{if(m===mode)return;setMode(m);if(m==="lines"){setSelPlan(null);setExcludedPlanItems(new Set());setItems(prev=>{const keep=prev.filter(i=>i.fromPlanIdx==null);return keep.length?keep:[blankItem(prices,presets)];});}else{setItems(prev=>prev.filter(i=>!isUntouched(i)));}}} style={{padding:"10px 12px",borderRadius:10,border:`1px solid ${mode===m?"#f0b429":"#1c2035"}`,background:mode===m?"#f0b42912":"#0a0c12",cursor:"pointer",textAlign:"center"}}>
                    <div style={{fontSize:12,fontWeight:600,color:mode===m?"#f0b429":"#9ca3bc"}}>{label}</div>
                  </div>
                ))}
              </div>
            </div></div>

            {mode==="plan"&&(
              <div style={S.card}><div style={S.cp}>
                <div style={S.lbl}>FLOOR PLAN</div>
                {plans.length===0?(
                  <div style={{fontSize:13,color:"#4a5170",textAlign:"center",padding:"12px 0"}}>No floor plans for {builder.name} yet. Add them in Settings.</div>
                ):plans.map(p=>(
                  <div key={p.id} onClick={()=>{if(selPlan?.id===p.id)return;setSelPlan(p);setExcludedPlanItems(new Set());dropPlanCustomizations();}} style={{borderRadius:10,border:`1px solid ${selPlan?.id===p.id?"#f0b429":"#1c2035"}`,background:selPlan?.id===p.id?"#f0b42912":"#0a0c12",padding:"10px 14px",marginBottom:8,cursor:"pointer",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                    <div>
                      <div style={{fontSize:13,fontWeight:600,color:"#e8eaf0"}}>{p.name}</div>
                      <div style={{fontSize:11,color:"#4a5170",marginTop:2}}>{p.items.length} items · {p.type}</div>
                    </div>
                    <div style={{display:"flex",alignItems:"center",gap:8}}>
                      <span style={S.tag(p.type==="duplex"?"#3b82f6":"#10b981",p.type==="duplex"?"#3b82f615":"#10b98115")}>{p.type.toUpperCase()}</span>
                      {selPlan?.id===p.id&&<span style={{color:"#f0b429"}}>✓</span>}
                    </div>
                  </div>
                ))}
                {selPlan&&(
                  <div style={{marginTop:4,padding:"10px 12px",background:"#0a0c12",borderRadius:10,border:"1px solid #1c2035"}}>
                    <div style={{fontSize:10,fontWeight:700,color:"#4a5170",marginBottom:8}}>PREVIEW ({jobType==="duplex"?"×2 DUPLEX":"×1 HOUSE"})</div>
                    {selPlan.items.map((it,i)=>{
                      const r=resolveItem(it);
                      return (
                        <div key={i} style={{padding:"5px 0",borderBottom:i<selPlan.items.length-1?"1px solid #1c2035":"none"}}>
                          <div style={{display:"flex",justifyContent:"space-between"}}>
                            <div style={{fontSize:11,fontWeight:600,color:"#c8cce0"}}>{r.itemLabel}</div>
                            <div style={{fontSize:11,fontWeight:700,color:"#f0b429"}}>{fmt(r.amount)}</div>
                          </div>
                          {r.detail&&<div style={{fontSize:10,color:"#4a5170",marginTop:1}}>{r.detail} × {r.displayQty}</div>}
                        </div>
                      );
                    })}
                    <div style={{...S.div,marginTop:8}}/>
                    <div style={{display:"flex",justifyContent:"space-between"}}>
                      <span style={{fontSize:11,fontWeight:700,color:"#9ca3bc"}}>Plan Total</span>
                      <span style={{fontSize:13,fontWeight:800,color:"#f0b429"}}>{fmt(selPlan.items.reduce((s,i)=>s+resolveItem(i).amount,0))}</span>
                    </div>
                  </div>
                )}
              </div></div>
            )}

            <button onClick={()=>{if(!streetName||!city)return;if(mode==="plan"&&!selPlan)return;setStep(3);}} style={{...S.btnP,opacity:(streetName&&city&&(mode==="lines"||selPlan))?1:0.35}}>
              {mode==="plan"?"Add One-Offs & Review →":"Add Line Items →"}
            </button>
          </>
        )}

        {/* STEP 3 */}
        {step===3&&(
          <>
            {mode==="plan"&&selPlan&&(
              <div style={S.card}><div style={S.cp}>
                <div style={{display:"flex",justifyContent:"space-between",marginBottom:2}}>
                  <div style={S.lbl}>FROM FLOOR PLAN: {selPlan.name.toUpperCase()}</div>
                  <span style={S.tag(mult===2?"#3b82f6":"#10b981",mult===2?"#3b82f615":"#10b98115")}>{mult===2?"DUPLEX ×2":"HOUSE ×1"}</span>
                </div>
                <div style={{fontSize:10,color:"#4a5170",marginBottom:10}}>Tap a row to leave it off · tap Change to adjust it for this job only</div>
                {selPlan.items.map((it,i)=>{
                  const r=resolveItem(it);
                  const excluded=excludedPlanItems.has(i);
                  const customized=customizedPlanIdx.has(i);
                  const off=excluded||customized;
                  const toggle=()=>{
                    if(customized)return;
                    setExcludedPlanItems(prev=>{
                      const next=new Set(prev);
                      if(next.has(i))next.delete(i);else next.add(i);
                      return next;
                    });
                  };
                  return (
                    <div key={i} style={{padding:"7px 0",borderBottom:i<selPlan.items.length-1?"1px solid #1c2035":"none",display:"flex",alignItems:"center",gap:10}}>
                      <div onClick={toggle} style={{flex:1,minWidth:0,display:"flex",alignItems:"center",gap:10,cursor:customized?"default":"pointer",opacity:off?0.35:1}}>
                        <div style={{width:18,height:18,borderRadius:4,border:`1.5px solid ${excluded?"#ef4444":customized?"#8b5cf6":"#f0b429"}`,background:off?"transparent":"#f0b42918",flexShrink:0,display:"flex",alignItems:"center",justifyContent:"center"}}>
                          {!off&&<span style={{fontSize:11,color:"#f0b429",lineHeight:1}}>✓</span>}
                          {customized&&<span style={{fontSize:10,color:"#8b5cf6",lineHeight:1}}>✎</span>}
                        </div>
                        <div style={{flex:1,minWidth:0}}>
                          <div style={{display:"flex",justifyContent:"space-between"}}>
                            <div style={{fontSize:12,fontWeight:600,color:"#c8cce0",textDecoration:off?"line-through":"none"}}>{r.itemLabel}</div>
                            <div style={{fontSize:12,fontWeight:700,color:off?"#4a5170":"#e8eaf0"}}>{fmt(r.amount)}</div>
                          </div>
                          <div style={{fontSize:10,color:"#4a5170",marginTop:2}}>{r.detail} · qty {r.displayQty} · {fmt(r.unitPrice)}/unit</div>
                        </div>
                      </div>
                      {customized
                        ? <span style={{flexShrink:0,fontSize:10,fontWeight:700,color:"#8b5cf6",whiteSpace:"nowrap"}}>changed ↓</span>
                        : <button onClick={()=>customizePlanItem(i)} style={{flexShrink:0,background:"none",border:"1px solid #1c2035",borderRadius:8,color:"#9ca3bc",fontSize:11,padding:"4px 9px",cursor:"pointer",whiteSpace:"nowrap"}}>✎ Change</button>}
                    </div>
                  );
                })}
                {excludedPlanItems.size>0&&(
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginTop:10,paddingTop:8,borderTop:"1px solid #1c2035"}}>
                    <span style={{fontSize:11,color:"#ef4444"}}>{excludedPlanItems.size} item{excludedPlanItems.size!==1?"s":""} excluded</span>
                    <button onClick={()=>setExcludedPlanItems(new Set())} style={{background:"none",border:"1px solid #1c2035",borderRadius:6,color:"#9ca3bc",fontSize:11,padding:"3px 10px",cursor:"pointer"}}>Include All</button>
                  </div>
                )}
              </div></div>
            )}

            {mult===2&&items.some(i=>i.scope==="split")&&(
              <div style={{...S.card,border:"1px solid #8b5cf633"}}><div style={S.cp}>
                <div style={S.lbl}>SIDE NAMES (shown on the invoice)</div>
                <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
                  {[0,1].map(n=>(
                    <input key={n} value={sideLabels[n]} placeholder={n===0?"Side A":"Side B"}
                      onChange={e=>{const next=[...sideLabels];next[n]=e.target.value;setSideLabelOverride(next);}} style={S.inp}/>
                  ))}
                </div>
                {sideLabelOverride&&<button onClick={()=>setSideLabelOverride(null)} style={{background:"none",border:"none",color:"#4a5170",fontSize:11,cursor:"pointer",padding:"6px 0 0"}}>Reset to names from the address</button>}
              </div></div>
            )}

            {items.map(item=>{
              const r=resolveItem(item);
              const {inputType,amount}=r;
              const preset=presets.find(p=>p.desc===item.desc)||{};
              const scope=itemScope(item,preset,mult);
              const canScope=mult===2&&inputType!=="manual_price";
              const isSplit=canScope&&scope==="split";
              const perSide=mult===2&&scope==="each";
              const unitLbl=item.unit&&item.unit!=="job"?item.unit:"QTY";
              const resetPrice=()=>{const p=presets.find(p=>p.desc===item.desc);setItems(prev=>prev.map(it=>it.id===item.id?{...it,price:prices[item.desc]??p?.price??0,priceOverridden:false}:it));};
              const scopeBar=canScope&&(
                <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:6,marginBottom:8}}>
                  {[["each","Both sides","same ×2"],["split","Sides differ","enter each"],["job","One time","×1"]].map(([sc,label,sub])=>(
                    <button key={sc} onClick={()=>setScope(item.id,sc)} style={{padding:"7px 4px",borderRadius:8,border:`1px solid ${scope===sc?"#f0b429":"#1c2035"}`,background:scope===sc?"#f0b42914":"#0a0c12",cursor:"pointer",textAlign:"center"}}>
                      <div style={{fontSize:11,fontWeight:700,color:scope===sc?"#f0b429":"#9ca3bc"}}>{label}</div>
                      <div style={{fontSize:9,color:scope===sc?"#f0b42999":"#4a5170",marginTop:1}}>{sub}</div>
                    </button>
                  ))}
                </div>
              );
              const amountBox=(
                <div>
                  <div style={{...S.lbl,fontSize:9}}>AMOUNT</div>
                  <div style={{...S.inp,color:"#f0b429",fontWeight:700,display:"flex",alignItems:"center"}}>{fmt(amount)}</div>
                </div>
              );
              const splitInputs=(
                <div style={{marginBottom:8}}>
                  <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:8}}>
                    {["a","b"].map((side,n)=>(
                      <div key={side}>
                        <div style={{...S.lbl,fontSize:9,color:"#8b5cf6"}}>{(sideLabels[n]||(n===0?"Side A":"Side B")).toUpperCase()} · {unitLbl}</div>
                        <input type="number" inputMode="decimal" value={item.sideQty?.[side]??""} onChange={e=>setSideQty(item.id,side,e.target.value)} placeholder="0" style={S.inp}/>
                      </div>
                    ))}
                  </div>
                  {(r.rows||[r]).filter(x=>x.amount>0).map((x,n)=>(
                    <div key={n} style={{display:"flex",justifyContent:"space-between",fontSize:11,color:"#9ca3bc",padding:"2px 0"}}>
                      <span style={{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",marginRight:8}}>{x.detail} × {x.displayQty}</span>
                      <span style={{fontWeight:700,color:"#e8eaf0",flexShrink:0}}>{fmt(x.amount)}</span>
                    </div>
                  ))}
                  <div style={{display:"flex",justifyContent:"space-between",fontSize:12,fontWeight:700,color:"#f0b429",paddingTop:4}}>
                    <span>Line total</span><span>{fmt(amount)}</span>
                  </div>
                </div>
              );
              const priceRow=(
                <div style={{display:"flex",alignItems:"center",gap:6,minWidth:0}}>
                  {!item.priceOverridden
                    ? <><div style={{fontSize:11,color:"#4a5170"}}>Rate: ${item.price}{item.unit?`/${item.unit}`:""}</div><button onClick={()=>updItem(item.id,"priceOverridden",true)} style={{background:"none",border:"1px solid #1c2035",color:"#9ca3bc",fontSize:11,padding:"3px 8px",borderRadius:8,cursor:"pointer"}}>Override</button></>
                    : <><span style={{fontSize:11,color:"#4a5170"}}>$</span><input type="number" inputMode="decimal" value={item.price} onChange={e=>updItem(item.id,"price",e.target.value)} style={{...S.inp,width:90,fontSize:12}}/><button onClick={resetPrice} style={{background:"none",border:"1px solid #ef444430",color:"#ef4444",fontSize:11,padding:"3px 8px",borderRadius:8,cursor:"pointer"}}>Reset</button></>
                  }
                </div>
              );
              return (
                <div key={item.id} style={{...S.card,border:item.fromPlanIdx!=null?"1px solid #8b5cf644":S.card.border}}><div style={S.cp}>
                  <div style={{display:"flex",justifyContent:"space-between",marginBottom:8}}>
                    <div style={{...S.lbl,color:item.fromPlanIdx!=null?"#8b5cf6":S.lbl.color}}>{item.fromPlanIdx!=null?"CHANGED FROM FLOOR PLAN":item.isCustom?"CUSTOM ITEM":mode==="plan"?"ONE-OFF ITEM":"LINE ITEM"}{item.sideLabel&&scope==="job"?` · ${item.sideLabel.toUpperCase()}`:""}</div>
                    {(items.length>1||item.isCustom||mode==="plan")&&<button onClick={()=>delItem(item.id)} style={{background:"none",border:"none",color:"#4a5170",fontSize:item.fromPlanIdx!=null?11:15,cursor:"pointer"}}>{item.fromPlanIdx!=null?"Undo ✕":"✕"}</button>}
                  </div>
                  {item.isCustom ? (
                    <>
                      {categories.length>0&&(
                        <select value={item.categoryId||"cat_other"} onChange={e=>updItem(item.id,"categoryId",e.target.value)} style={{...S.sel,marginBottom:8}}>
                          {categories.map(cat=><option key={cat.id} value={cat.id}>{cat.name}</option>)}
                        </select>
                      )}
                      <input value={item.desc} onChange={e=>updItem(item.id,"desc",e.target.value)} placeholder="Description (e.g. Electrical outlet repair)" style={{...S.inp,marginBottom:8}}/>
                      <div style={{display:"flex",gap:4,marginBottom:8}}>
                        {["SF","LF","job","hr"].map(u=>(
                          <button key={u} onClick={()=>updItem(item.id,"unit",u)}
                            style={{flex:1,padding:"6px 0",background:item.unit===u?"#f0b42920":"#0a0c12",border:`1px solid ${item.unit===u?"#f0b429":"#1c2035"}`,color:item.unit===u?"#f0b429":"#4a5170",borderRadius:8,fontSize:11,fontWeight:item.unit===u?700:400,cursor:"pointer"}}>
                            {u}
                          </button>
                        ))}
                      </div>
                      {scopeBar}
                      {isSplit ? splitInputs : (
                        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:8}}>
                          <div>
                            <div style={{...S.lbl,fontSize:9}}>{unitLbl}{perSide?" PER SIDE":""}</div>
                            <input type="number" inputMode="decimal" value={item.qty} onChange={e=>updItem(item.id,"qty",e.target.value)} placeholder="0" style={S.inp}/>
                          </div>
                          {amountBox}
                        </div>
                      )}
                      <div style={{display:"flex",alignItems:"center",gap:6}}>
                        <span style={{fontSize:11,color:"#4a5170",flexShrink:0}}>$</span>
                        <input type="number" inputMode="decimal" value={item.price} onChange={e=>updItem(item.id,"price",e.target.value)} placeholder="0.00" style={{...S.inp,flex:1,fontSize:12}}/>
                        <span style={{fontSize:11,color:"#4a5170",flexShrink:0}}>/{item.unit}</span>
                      </div>
                    </>
                  ) : (
                    <>
                      <select value={item.desc} onChange={e=>updItem(item.id,"desc",e.target.value)} style={{...S.sel,marginBottom:8}}>
                        {!presets.some(p=>p.desc===item.desc)&&<option value={item.desc}>{item.desc}</option>}
                        {categories.length>0 ? (
                          categories.map(cat=>{
                            const catItems=presets.filter(p=>(p.categoryId||"cat_other")===cat.id);
                            if(!catItems.length) return null;
                            return <optgroup key={cat.id} label={cat.name}>{catItems.map(p=><option key={p.desc} value={p.desc}>{p.desc}</option>)}</optgroup>;
                          })
                        ) : presets.map(p=><option key={p.desc} value={p.desc}>{p.desc}</option>)}
                      </select>
                      {scopeBar}
                      {!isSplit&&r.detail&&<div style={{background:"#0a0c12",border:"1px solid #1c2035",borderRadius:10,padding:"8px 12px",marginBottom:8,fontSize:12,color:"#4a5170"}}>{r.detail}{r.displayQty>1?` × ${r.displayQty}`:""}</div>}
                      {inputType==="quantity"&&(
                        <div style={{display:"flex",flexDirection:"column",gap:8}}>
                          {isSplit ? splitInputs : (
                            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
                              <div>
                                <div style={{...S.lbl,fontSize:9}}>{unitLbl}{perSide?" PER SIDE":""}</div>
                                <input type="number" inputMode="decimal" value={item.qty} onChange={e=>updItem(item.id,"qty",e.target.value)} placeholder="0" style={S.inp}/>
                              </div>
                              {amountBox}
                            </div>
                          )}
                          {priceRow}
                        </div>
                      )}
                      {inputType==="fixed"&&(
                        <div style={{display:"flex",flexDirection:"column",gap:8}}>
                          {isSplit ? splitInputs : (
                            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
                              <div>
                                <div style={{...S.lbl,fontSize:9}}>HOW MANY{perSide?" PER SIDE":""}</div>
                                <input type="number" inputMode="numeric" value={item.count??"1"} onChange={e=>updItem(item.id,"count",e.target.value)} placeholder="1" style={S.inp}/>
                              </div>
                              {amountBox}
                            </div>
                          )}
                          {priceRow}
                        </div>
                      )}
                      {inputType==="manual_price"&&(
                        <div style={{display:"flex",alignItems:"center",gap:8}}>
                          <span style={{fontSize:11,color:"#4a5170"}}>$</span>
                          <input type="number" inputMode="decimal" value={item.price} onChange={e=>updItem(item.id,"price",e.target.value)} placeholder="0.00" style={{...S.inp,flex:1}}/>
                        </div>
                      )}
                    </>
                  )}
                </div></div>
              );
            })}

            <div style={S.card}><div style={S.cp}>
              <div style={S.lbl}>ADD {mode==="plan"?"A ONE-OFF":"AN ITEM"} — TAP TO ADD</div>
              <div style={{display:"flex",flexWrap:"wrap",gap:6}}>
                {presets.map(p=>(
                  <button key={p.desc} onClick={()=>addPreset(p)} style={{padding:"7px 10px",background:"#0a0c12",border:"1px solid #1c2035",borderRadius:100,color:"#c8cce0",fontSize:11,fontWeight:600,cursor:"pointer"}}>+ {p.desc}</button>
                ))}
                <button onClick={()=>setItems(prev=>[...prev.filter(i=>!isUntouched(i)),blankCustomItem()])} style={{padding:"7px 10px",background:"#8b5cf608",border:"1px dashed #8b5cf655",borderRadius:100,color:"#8b5cf6",fontSize:11,fontWeight:600,cursor:"pointer"}}>+ Custom item</button>
              </div>
            </div></div>

            <div style={S.card}><div style={S.cp}>
              <div style={S.lbl}>NOTES (optional)</div>
              <textarea value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Any special instructions..." rows={2} style={{...S.inp,resize:"none",lineHeight:1.5}}/>
            </div></div>

            <div style={S.card}><div style={S.cp}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:10}}>
                <div style={S.lbl}>ATTACH RECEIPTS (optional)</div>
                <span style={{fontSize:10,color:"#4a5170"}}>{receipts.filter(r=>!r.uploading&&!r.error).length} attached</span>
              </div>
              {receipts.length>0&&(
                <div style={{display:"flex",flexWrap:"wrap",gap:8,marginBottom:10}}>
                  {receipts.map((r,i)=>(
                    <div key={r._key||i} style={{position:"relative",width:72,height:72}}>
                      <img src={r.url} alt="receipt" style={{width:72,height:72,objectFit:"cover",borderRadius:8,border:`1px solid ${r.error?"#ef4444":"#1c2035"}`,opacity:r.uploading?0.5:1}}/>
                      {r.uploading&&(
                        <div style={{position:"absolute",inset:0,display:"flex",alignItems:"center",justifyContent:"center",background:"rgba(10,12,18,0.55)",borderRadius:8}}>
                          <style>{`@keyframes rsp{to{transform:rotate(360deg)}}`}</style>
                          <div style={{width:18,height:18,border:"2px solid #f0b42944",borderTopColor:"#f0b429",borderRadius:"50%",animation:"rsp 0.7s linear infinite"}}/>
                        </div>
                      )}
                      {r.error&&(
                        <div onClick={()=>{
                          const invNumForPath=`${builder?.prefix||"INV"}${String((builderNums[bId]??0)+bundle.filter(x=>x.builderId===bId).length+1).padStart(3,"0")}`;
                          setReceipts(prev=>prev.map((x,j)=>j===i?{...x,error:false,uploading:true}:x));
                          fetch(r.url).then(res=>res.blob()).then(blob=>{
                            const storageRef=ref(storage,`receipts/${invNumForPath}/${Date.now()}_${r.name}`);
                            return uploadBytes(storageRef,blob);
                          }).then(snap=>getDownloadURL(snap.ref)).then(url=>{
                            setReceipts(prev=>prev.map((x,j)=>j===i?{...x,url,uploading:false,error:false}:x));
                          }).catch(()=>{
                            setReceipts(prev=>prev.map((x,j)=>j===i?{...x,uploading:false,error:true}:x));
                          });
                        }} style={{position:"absolute",inset:0,display:"flex",alignItems:"center",justifyContent:"center",background:"rgba(239,68,68,0.6)",borderRadius:8,cursor:"pointer"}}>
                          <span style={{fontSize:9,fontWeight:700,color:"#fff",textAlign:"center"}}>Tap to retry</span>
                        </div>
                      )}
                      {!r.uploading&&(
                        <button onClick={()=>setReceipts(prev=>prev.filter((_,j)=>j!==i))}
                          style={{position:"absolute",top:-6,right:-6,width:18,height:18,borderRadius:"50%",background:"#ef4444",border:"none",color:"#fff",fontSize:11,cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center"}}>✕</button>
                      )}
                      <div style={{fontSize:9,color:"#4a5170",marginTop:3,textAlign:"center",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",maxWidth:72}}>{r.name}</div>
                    </div>
                  ))}
                </div>
              )}
              <label style={{display:"block",width:"100%",padding:12,background:"none",color:"#f0b429",borderRadius:10,border:"1px dashed #f0b42944",fontSize:13,fontWeight:600,cursor:"pointer",textAlign:"center",boxSizing:"border-box"}}>
                📎 Add Receipt Image
                <input type="file" accept="image/*" multiple style={{display:"none"}}
                  onChange={e=>{
                    const files=Array.from(e.target.files);
                    const invNumForPath=`${builder?.prefix||"INV"}${String((builderNums[bId]??0)+bundle.filter(x=>x.builderId===bId).length+1).padStart(3,"0")}`;
                    files.forEach(file=>{
                      const localUrl=URL.createObjectURL(file);
                      const _key=Date.now()+Math.random();
                      setReceipts(prev=>[...prev,{_key,name:file.name,url:localUrl,uploading:true,error:false}]);
                      const storageRef=ref(storage,`receipts/${invNumForPath}/${Date.now()}_${file.name}`);
                      uploadBytes(storageRef,file).then(snap=>getDownloadURL(snap.ref)).then(url=>{
                        setReceipts(prev=>prev.map(r=>r._key===_key?{...r,url,uploading:false}:r));
                      }).catch(()=>{
                        setReceipts(prev=>prev.map(r=>r._key===_key?{...r,uploading:false,error:true}:r));
                      });
                    });
                    e.target.value="";
                  }}/>
              </label>
              {receipts.length>0&&<div style={{fontSize:10,color:"#4a5170",textAlign:"center",marginTop:6}}>Receipt images will be attached to the email</div>}
            </div></div>

            <div style={{...S.card,border:"1px solid #f0b42930"}}><div style={{...S.cp,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <div>
                <div style={{fontSize:13,fontWeight:700,color:"#9ca3bc"}}>INVOICE TOTAL</div>
                <div style={{fontSize:11,color:"#4a5170",marginTop:2}}>{jobType==="duplex"?"Duplex — quantities ×2":"House — quantities ×1"}</div>
              </div>
              <div style={{fontSize:28,fontWeight:800,color:"#f0b429"}}>{fmt(total)}</div>
            </div></div>

            <button onClick={generate} style={{...S.btnP,opacity:total>0?1:0.35}}>Generate Invoice ✓</button>
          </>
        )}
      </div>
    </div>
  );
}

// ─── TRACKER SCREEN ───────────────────────────────────────────────────────────

function TrackerScreen({builders,invoices,setScreen,tBld,setTBld,onDuplicate,onViewInvoice,onMarkPaid,onDeleteInvoice,onSaveManualInvoice,resetKey}) {
  const w = useWindowWidth();
  const isTablet = w >= 768;
  const isDesktop = w >= 1024;
  const [confirmPay,setConfirmPay]=useState(null);
  const [confirmDelete,setConfirmDelete]=useState(null);
  const [showManual,setShowManual]=useState(false);
  const [manualForm,setManualForm]=useState({builderId:"",invoiceNum:"",address:"",city:"",date:todayStr(),jobType:"duplex",amount:"",notes:"",status:"active",datePaid:todayStr()});
  const [manualSaving,setManualSaving]=useState(false);
  const displayed=tBld?invoices.filter(i=>i.builder===tBld):invoices;
  const activeB=tBld?builders.find(b=>b.id===tBld):null;

  if(showManual){
    const saveManual=async()=>{
      if(!manualForm.builderId||!manualForm.invoiceNum||!manualForm.address||!manualForm.amount)return;
      setManualSaving(true);
      try{
        await onSaveManualInvoice(manualForm);
        setShowManual(false);
        setManualForm({builderId:"",invoiceNum:"",address:"",city:"",date:todayStr(),jobType:"duplex",amount:"",notes:"",status:"active",datePaid:todayStr()});
      }finally{setManualSaving(false);}
    };
    return (
      <div style={{paddingBottom:16}}>
        <div style={S.hdr}>
          <button style={S.btnBk} onClick={()=>setShowManual(false)}>← Back</button>
          <div style={S.eye}>TRACKER</div>
          <div style={S.ttl}>Log Manual Invoice</div>
          <div style={{fontSize:12,color:"#4a5170",marginTop:4}}>Record an invoice not created in the app</div>
        </div>
        <div style={{padding:"0 16px",display:"flex",flexDirection:"column",gap:12}}>
          <div style={S.card}><div style={S.cp}>
            <div style={S.lbl}>BUILDER</div>
            <select value={manualForm.builderId} onChange={e=>setManualForm(p=>({...p,builderId:e.target.value,invoiceNum:""}))} style={S.sel}>
              <option value="">Select builder...</option>
              {builders.map(b=><option key={b.id} value={b.id}>{b.name} ({b.prefix})</option>)}
            </select>
          </div></div>
          <div style={S.card}><div style={S.cp}>
            <div style={S.lbl}>INVOICE NUMBER</div>
            <input value={manualForm.invoiceNum} onChange={e=>setManualForm(p=>({...p,invoiceNum:e.target.value.toUpperCase()}))} placeholder={manualForm.builderId?(()=>{const b=builders.find(b=>b.id===manualForm.builderId);return b?`e.g. ${b.prefix}023`:""})():""} style={S.inp}/>
          </div></div>
          <div style={S.card}><div style={S.cp}>
            <div style={S.lbl}>ADDRESS</div>
            <input value={manualForm.address} onChange={e=>setManualForm(p=>({...p,address:e.target.value}))} placeholder="e.g. 2417/19 Newton St" style={{...S.inp,marginBottom:8}}/>
            <div style={{fontSize:9,fontWeight:700,color:"#4a5170",letterSpacing:"0.1em",marginBottom:4}}>CITY, STATE ZIP</div>
            <input value={manualForm.city} onChange={e=>setManualForm(p=>({...p,city:e.target.value}))} placeholder="e.g. Newton, KS 67114" style={S.inp}/>
          </div></div>
          <div style={S.card}><div style={S.cp}>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12}}>
              <div><div style={S.lbl}>DATE INVOICED</div><input value={manualForm.date} onChange={e=>setManualForm(p=>({...p,date:e.target.value}))} style={S.inp}/></div>
              <div><div style={S.lbl}>AMOUNT ($)</div><input type="number" value={manualForm.amount} onChange={e=>setManualForm(p=>({...p,amount:e.target.value}))} placeholder="0.00" style={S.inp}/></div>
            </div>
          </div></div>
          <div style={S.card}><div style={S.cp}>
            <div style={S.lbl}>JOB TYPE</div>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
              {[["duplex","Duplex"],["house","House"]].map(([t,label])=>(
                <div key={t} onClick={()=>setManualForm(p=>({...p,jobType:t}))} style={{padding:"10px 12px",borderRadius:10,border:`1px solid ${manualForm.jobType===t?"#f0b429":"#1c2035"}`,background:manualForm.jobType===t?"#f0b42912":"#0a0c12",cursor:"pointer",textAlign:"center"}}>
                  <div style={{fontSize:12,fontWeight:600,color:manualForm.jobType===t?"#f0b429":"#9ca3bc"}}>{label}</div>
                </div>
              ))}
            </div>
          </div></div>
          <div style={S.card}><div style={S.cp}>
            <div style={S.lbl}>STATUS</div>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:manualForm.status==="paid"?12:0}}>
              {[["active","Active (Outstanding)"],["paid","Paid"]].map(([s,label])=>(
                <div key={s} onClick={()=>setManualForm(p=>({...p,status:s}))} style={{padding:"10px 12px",borderRadius:10,border:`1px solid ${manualForm.status===s?(s==="paid"?"#10b981":"#3b82f6"):"#1c2035"}`,background:manualForm.status===s?(s==="paid"?"#10b98112":"#3b82f612"):"#0a0c12",cursor:"pointer",textAlign:"center"}}>
                  <div style={{fontSize:12,fontWeight:600,color:manualForm.status===s?(s==="paid"?"#10b981":"#3b82f6"):"#9ca3bc"}}>{label}</div>
                </div>
              ))}
            </div>
            {manualForm.status==="paid"&&(
              <><div style={{fontSize:9,fontWeight:700,color:"#4a5170",letterSpacing:"0.1em",marginBottom:4}}>DATE PAID</div>
              <input value={manualForm.datePaid} onChange={e=>setManualForm(p=>({...p,datePaid:e.target.value}))} style={S.inp}/></>
            )}
          </div></div>
          <div style={S.card}><div style={S.cp}>
            <div style={S.lbl}>NOTES (optional)</div>
            <input value={manualForm.notes} onChange={e=>setManualForm(p=>({...p,notes:e.target.value}))} placeholder="Any notes..." style={S.inp}/>
          </div></div>
          <button onClick={saveManual} disabled={manualSaving} style={{...S.btnP,opacity:(manualForm.builderId&&manualForm.invoiceNum&&manualForm.address&&manualForm.amount&&!manualSaving)?1:0.35}}>
            {manualSaving?"Saving…":"Save Invoice"}
          </button>
        </div>
      </div>
    );
  }

  const doMarkPaid=async id=>{
    const inv=invoices.find(i=>i.id===id);
    if(!inv)return;
    await onMarkPaid(inv);
    setConfirmPay(null);
  };

  const doDelete=async id=>{
    const inv=invoices.find(i=>i.id===id);
    if(!inv)return;
    await onDeleteInvoice(inv);
    setConfirmDelete(null);
  };

  return (
    <div style={{paddingBottom:16}}>
      {confirmPay&&(
        <ConfirmModal
          title="Mark as Paid?"
          message={`Move ${confirmPay.invoiceNum} (${fmt(confirmPay.amount)}) to the Paid Invoice Log?`}
          confirmLabel="Mark Paid"
          onConfirm={()=>doMarkPaid(confirmPay.id)}
          onCancel={()=>setConfirmPay(null)}
        />
      )}
      {confirmDelete&&(
        <ConfirmModal
          title="Delete Invoice?"
          message={`Delete invoice ${confirmDelete.invoiceNum}? This cannot be undone.`}
          confirmLabel="Delete"
          danger={true}
          onConfirm={()=>doDelete(confirmDelete.id)}
          onCancel={()=>setConfirmDelete(null)}
        />
      )}
      <div style={S.hdr}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start"}}>
          <div style={S.eye}>INVOICE TRACKER</div>
          <button onClick={()=>setShowManual(true)} style={{background:"#f0b42918",border:"1px solid #f0b42930",color:"#f0b429",borderRadius:8,padding:"5px 12px",fontSize:11,fontWeight:700,cursor:"pointer",marginTop:2}}>+ Log Manual</button>
        </div>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
          <div style={S.ttl}>{activeB?activeB.name:"All Builders"}</div>
          {tBld&&<button onClick={()=>setTBld(null)} style={{background:"#1c2035",border:"none",color:"#9ca3bc",fontSize:11,padding:"5px 12px",borderRadius:8,cursor:"pointer"}}>All</button>}
        </div>
        <div style={{fontSize:12,color:"#4a5170",marginTop:4}}>
          {displayed.length} invoice{displayed.length!==1?"s":""} · {fmt(displayed.reduce((s,i)=>s+i.amount,0))} outstanding
        </div>
      </div>

      {!tBld&&(
        <div style={{padding:"0 16px 12px",display:"flex",gap:8,overflowX:"auto"}}>
          {builders.filter(b=>invoices.some(i=>i.builder===b.id)).map(b=>(
            <button key={b.id} onClick={()=>setTBld(b.id)} style={{background:"#12151f",border:`1px solid ${b.color}44`,color:b.color,borderRadius:100,padding:"6px 14px",fontSize:11,fontWeight:700,cursor:"pointer",whiteSpace:"nowrap",flexShrink:0}}>{b.prefix}</button>
          ))}
        </div>
      )}

      <div style={{padding:"0 16px"}}>
        {displayed.length===0&&<div style={{textAlign:"center",padding:"48px 0",color:"#4a5170",fontSize:14}}>No outstanding invoices</div>}
        <div style={{display:"grid",gridTemplateColumns:isDesktop?"1fr 1fr 1fr":isTablet?"1fr 1fr":"1fr",gap:10}}>
        {displayed.map(inv=>{
          const b=builders.find(b=>b.id===inv.builder);
          const days=ageDays(inv.date);
          const overdue=days>14;
          return (
            <div key={inv.id} style={{...S.card,marginBottom:0,border:`1px solid ${overdue?"#ef444330":"#1c2035"}`}}>
              <div style={S.cp}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:8}}>
                  <div>
                    <div style={{display:"flex",alignItems:"center",gap:8}}>
                      <div style={{fontSize:13,fontWeight:700,color:b.color,fontFamily:"monospace"}}>{inv.invoiceNum}</div>
                      {overdue&&<span style={S.tag("#ef4444","#ef444415")}>{days}d</span>}
                    </div>
                    <div style={{fontSize:12,color:"#9ca3bc",marginTop:3}}>{inv.address}</div>
                    {inv.floorPlan&&<div style={{fontSize:11,color:"#4a5170",marginTop:1}}>📐 {inv.floorPlan}</div>}
                    <div style={{fontSize:11,color:"#4a5170",marginTop:1}}>{inv.date} · {inv.jobType==="duplex"?"Duplex":"House"}</div>
                  </div>
                  <div style={{fontSize:17,fontWeight:800,color:"#f0b429"}}>{fmt(inv.amount)}</div>
                </div>
                <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr 1fr",gap:6}}>
                  <button onClick={()=>onViewInvoice(inv)} style={{padding:"7px",background:"#1c2035",border:"none",color:"#9ca3bc",borderRadius:8,fontSize:11,fontWeight:600,cursor:"pointer"}}>View</button>
                  <button onClick={()=>onDuplicate(inv)} style={{padding:"7px",background:"#f0b42918",border:"1px solid #f0b42930",color:"#f0b429",borderRadius:8,fontSize:11,fontWeight:600,cursor:"pointer"}}>Duplicate</button>
                  <button onClick={()=>setConfirmPay(inv)} style={{padding:"7px",background:"#10b98118",border:"1px solid #10b98144",color:"#10b981",borderRadius:8,fontSize:11,fontWeight:700,cursor:"pointer"}}>Mark Paid ✓</button>
                  <button onClick={()=>setConfirmDelete(inv)} style={{padding:"7px",background:"#ef444418",border:"1px solid #ef444430",color:"#ef4444",borderRadius:8,fontSize:11,fontWeight:600,cursor:"pointer"}}>Delete</button>
                </div>
              </div>
            </div>
          );
        })}
        </div>
      </div>
    </div>
  );
}

// ─── FINANCE SCREEN ──────────────────────────────────────────────────────────

function HistoryScreen({builders, invoices, paid, onResend, resetKey, categories=[], presets=[]}) {
  const w = useWindowWidth();
  const isTablet = w >= 768;
  const isDesktop = w >= 1024;
  const [tab, setTab] = useState("overview");
  const [selMonth, setSelMonth] = useState(null);
  useEffect(()=>{ setTab("overview"); setSelMonth(null); },[resetKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const now = new Date();
  const currentYear = now.getFullYear();

  // ── helpers ──
  // All invoices sent this year — paid + active (production view)
  const allInvoiced = [
    ...paid.map(i => ({...i, isPaid:true})),
    ...invoices.map(i => ({...i, dateInvoiced:i.date, isPaid:false})),
  ];
  const paidYear = allInvoiced.filter(i => {
    const [,,y] = i.dateInvoiced.split("/");
    return parseInt("20"+y) === currentYear;
  });
  const collectedYear = paid.filter(i => {
    const [,,y] = i.dateInvoiced.split("/");
    return parseInt("20"+y) === currentYear;
  });

  const monthName = m => ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][m-1];

  // Build monthly data for all 12 months
  const monthlyData = Array.from({length:12},(_,i)=>{
    const m = i+1;
    const invoices = paidYear.filter(inv => {
      const [mo] = inv.dateInvoiced.split("/");
      return parseInt(mo) === m;
    });
    return { month:m, label:monthName(m), invoices, total:invoices.reduce((s,i)=>s+i.amount,0), count:invoices.length };
  });

  const ytd = paidYear.reduce((s,i)=>s+i.amount,0);
  const ytdCollected = collectedYear.reduce((s,i)=>s+i.amount,0);
  const maxMonth = Math.max(...monthlyData.map(m=>m.total), 1);
  const avgPerInvoice = paidYear.length ? ytd / paidYear.length : 0;

  // Builder breakdown
  const builderBreakdown = builders.map(b => {
    const bInvs = paidYear.filter(i=>i.builder===b.id);
    return { ...b, total:bInvs.reduce((s,i)=>s+i.amount,0), count:bInvs.length, avg:bInvs.length?bInvs.reduce((s,i)=>s+i.amount,0)/bInvs.length:0 };
  }).filter(b=>b.count>0).sort((a,b)=>b.total-a.total);

  const thisMonthData = monthlyData[now.getMonth()];
  const lastMonthData = monthlyData[now.getMonth()>0 ? now.getMonth()-1 : 0] || {total:0,count:0};
  const momChange = lastMonthData.total > 0 ? ((thisMonthData.total - lastMonthData.total) / lastMonthData.total * 100) : 0;

  // Selected month detail
  const monthDetail = selMonth ? monthlyData[selMonth-1] : null;

  return (
    <div style={{paddingBottom:16}}>
      {/* Header */}
      <div style={{...S.hdr, paddingBottom:20}}>
        <div style={S.eye}>FINANCE</div>
        <div style={S.ttl}>{currentYear} Overview</div>
        <div style={{display:"flex",gap:16,marginTop:12}}>
          <div style={{background:"#10b98115",borderRadius:10,padding:"10px 14px",border:"1px solid #10b98130",flex:1}}>
            <div style={{fontSize:9,fontWeight:700,color:"#10b981",letterSpacing:"0.1em",marginBottom:3}}>INVOICED</div>
            <div style={{fontSize:17,fontWeight:800,color:"#10b981"}}>{fmt(ytd)}</div>
            <div style={{fontSize:10,color:"#4a5170",marginTop:1}}>{paidYear.length} invoices sent</div>
          </div>
          <div style={{background:"#3b82f615",borderRadius:10,padding:"10px 14px",border:"1px solid #3b82f630",flex:1}}>
            <div style={{fontSize:9,fontWeight:700,color:"#3b82f6",letterSpacing:"0.1em",marginBottom:3}}>COLLECTED</div>
            <div style={{fontSize:17,fontWeight:800,color:"#3b82f6"}}>{fmt(ytdCollected)}</div>
            <div style={{fontSize:10,color:"#4a5170",marginTop:1}}>{collectedYear.length} invoices paid</div>
          </div>
        </div>
      </div>

      {/* Sub-tab nav */}
      <div style={{display:"flex",gap:0,margin:"0 16px 16px",background:"#12151f",borderRadius:12,padding:4,border:"1px solid #1c2035"}}>
        {[["overview","Overview"],["months","By Month"],["builders","By Builder"],["log","Invoice Log"]].map(([t,label])=>(
          <button key={t} onClick={()=>{setTab(t);setSelMonth(null);}}
            style={{flex:1,padding:"8px 4px",borderRadius:9,border:"none",cursor:"pointer",fontSize:11,fontWeight:700,
              background:tab===t?"#f0b429":"none",
              color:tab===t?"#0a0c12":"#4a5170",
              transition:"all 0.15s"}}>
            {label}
          </button>
        ))}
      </div>

      <div style={{padding:"0 16px"}}>

        {/* ── OVERVIEW TAB ── */}
        {tab==="overview" && (
          <>
            {/* KPI cards */}
            <div style={{display:"grid",gridTemplateColumns:isDesktop?"1fr 1fr 1fr 1fr":"1fr 1fr",gap:10,marginBottom:14}}>
              <div style={{background:"#10b98115",borderRadius:12,padding:"14px",border:"1px solid #10b98130"}}>
                <div style={{fontSize:9,fontWeight:700,color:"#10b981",letterSpacing:"0.12em",marginBottom:4}}>YEAR TO DATE</div>
                <div style={{fontSize:20,fontWeight:800,color:"#10b981"}}>{fmt(ytd)}</div>
                <div style={{fontSize:10,color:"#4a5170",marginTop:2}}>{paidYear.length} invoices sent</div>
              </div>
              <div style={{background:"#3b82f615",borderRadius:12,padding:"14px",border:"1px solid #3b82f630"}}>
                <div style={{fontSize:9,fontWeight:700,color:"#3b82f6",letterSpacing:"0.12em",marginBottom:4}}>AVG PER INVOICE</div>
                <div style={{fontSize:20,fontWeight:800,color:"#3b82f6"}}>{fmt(avgPerInvoice)}</div>
                <div style={{fontSize:10,color:"#4a5170",marginTop:2}}>across all builders</div>
              </div>
              <div style={{background:"#f0b42915",borderRadius:12,padding:"14px",border:"1px solid #f0b42930"}}>
                <div style={{fontSize:9,fontWeight:700,color:"#f0b429",letterSpacing:"0.12em",marginBottom:4}}>THIS MONTH</div>
                <div style={{fontSize:20,fontWeight:800,color:"#f0b429"}}>{fmt(thisMonthData.total)}</div>
                <div style={{fontSize:10,color:momChange>=0?"#10b981":"#ef4444",marginTop:2,fontWeight:600}}>
                  {lastMonthData.total>0?<>{momChange>=0?"▲":"▼"} {Math.abs(momChange).toFixed(0)}% vs last month</>:<span style={{color:"#4a5170"}}>invoiced this month</span>}
                </div>
              </div>
              <div style={{background:"#8b5cf615",borderRadius:12,padding:"14px",border:"1px solid #8b5cf630"}}>
                <div style={{fontSize:9,fontWeight:700,color:"#8b5cf6",letterSpacing:"0.12em",marginBottom:4}}>BEST MONTH</div>
                {(() => {
                  const best = monthlyData.reduce((a,b)=>b.total>a.total?b:a, monthlyData[0]);
                  return <>
                    <div style={{fontSize:20,fontWeight:800,color:"#8b5cf6"}}>{fmt(best.total)}</div>
                    <div style={{fontSize:10,color:"#4a5170",marginTop:2}}>{best.label} · {best.count} invoices</div>
                  </>;
                })()}
              </div>
            </div>

            {/* Monthly bar chart */}
            <div style={{...S.card}}><div style={{...S.cp}}>
              <div style={{fontSize:10,fontWeight:700,color:"#4a5170",letterSpacing:"0.12em",marginBottom:14}}>MONTHLY REVENUE</div>
              <div style={{display:"flex",alignItems:"flex-end",gap:4,height:100,marginBottom:8}}>
                {monthlyData.map(m => {
                  const barH = m.total > 0 ? Math.max((m.total/maxMonth)*90, 4) : 0;
                  const isCurrent = m.month === now.getMonth()+1;
                  const isSelected = selMonth === m.month;
                  return (
                    <div key={m.month} style={{flex:1,display:"flex",flexDirection:"column",alignItems:"center",cursor:m.total>0?"pointer":"default"}}
                      onClick={()=>{ if(m.total>0){setSelMonth(m.month===selMonth?null:m.month); setTab("months");} }}>
                      <div style={{width:"100%",borderRadius:"3px 3px 0 0",
                        background: isSelected?"#f0b429":isCurrent?"#3b82f6":m.total>0?"#10b981":"#1c2035",
                        height:barH,transition:"all 0.2s",minHeight:m.total>0?4:0}}/>
                    </div>
                  );
                })}
              </div>
              <div style={{display:"flex",gap:4,marginBottom:4}}>
                {monthlyData.map(m=>(
                  <div key={m.month} style={{flex:1,textAlign:"center",fontSize:8,color:m.month===now.getMonth()+1?"#3b82f6":m.total>0?"#9ca3bc":"#2a2f45",fontWeight:m.month===now.getMonth()+1?700:400}}>
                    {m.label[0]}
                  </div>
                ))}
              </div>
              <div style={{display:"flex",gap:4,marginBottom:6}}>
                {monthlyData.map(m=>(
                  <div key={m.month} style={{flex:1,textAlign:"center"}}>
                    {m.total>0&&(
                      <div style={{fontSize:7,fontWeight:700,color:m.month===now.getMonth()+1?"#3b82f6":"#10b981",lineHeight:1.2}}>
                        {m.total>=1000?`${(m.total/1000).toFixed(1)}k`:fmt(m.total).replace("$","")}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <div style={{fontSize:10,color:"#4a5170",textAlign:"center"}}>By invoice date · tap a bar to drill in</div>
            </div></div>

            {/* Top builders quick view */}
            <div style={{...S.card,marginTop:4}}><div style={S.cp}>
              <div style={{fontSize:10,fontWeight:700,color:"#4a5170",letterSpacing:"0.12em",marginBottom:12}}>TOP BUILDERS THIS YEAR</div>
              {builderBreakdown.slice(0,3).map((b,i)=>(
                <div key={b.id} style={{display:"flex",alignItems:"center",gap:12,marginBottom:i<2?12:0}}>
                  <div style={{fontSize:13,fontWeight:800,color:"#2a2f45",width:16}}>{i+1}</div>
                  <div style={{width:32,height:32,borderRadius:8,background:b.color+"18",display:"flex",alignItems:"center",justifyContent:"center"}}>
                    <span style={{fontSize:9,fontWeight:800,color:b.color}}>{b.prefix}</span>
                  </div>
                  <div style={{flex:1}}>
                    <div style={{fontSize:13,fontWeight:600,color:"#e8eaf0"}}>{b.name}</div>
                    <div style={{fontSize:10,color:"#4a5170"}}>{b.count} invoices</div>
                  </div>
                  <div style={{textAlign:"right"}}>
                    <div style={{fontSize:14,fontWeight:700,color:"#10b981"}}>{fmt(b.total)}</div>
                    <div style={{width:`${(b.total/ytd)*100}%`,minWidth:4,height:3,background:b.color,borderRadius:2,marginLeft:"auto",marginTop:3}}/>
                  </div>
                </div>
              ))}
            </div></div>

            {/* Category breakdown */}
            {(() => {
              // Most lines don't carry a category of their own; look it up from the item they were built from.
              const presetCat = Object.fromEntries(presets.map(p=>[p.desc,p.categoryId||"cat_other"]));
              const known = new Set(categories.map(c=>c.id));
              const catOf = li => { const c = li.categoryId||presetCat[li.desc]||"cat_other"; return known.has(c)?c:"cat_other"; };
              const catTotals = categories.map(cat => {
                const total = paidYear.reduce((s,inv) =>
                  s + (inv.lineItems||[]).filter(li=>catOf(li)===cat.id).reduce((ss,li)=>ss+(li.amount||0),0), 0);
                return {...cat,total};
              }).filter(c=>c.total>0).sort((a,b)=>b.total-a.total);
              if (!catTotals.length) return null;
              // Invoices logged by hand have no line items; show them so the list adds up to the year.
              const itemized = catTotals.reduce((s,c)=>s+c.total,0);
              if (ytd-itemized>0.5) catTotals.push({id:"_none",name:"Not itemized (logged by hand)",color:"#3a3f55",total:ytd-itemized});
              const catGrand = catTotals.reduce((s,c)=>s+c.total,0);
              return (
                <div style={{...S.card,marginTop:4}}><div style={S.cp}>
                  <div style={{fontSize:10,fontWeight:700,color:"#4a5170",letterSpacing:"0.12em",marginBottom:12}}>BY CATEGORY THIS YEAR</div>
                  {catTotals.map((cat,i)=>(
                    <div key={cat.id} style={{display:"flex",alignItems:"center",gap:10,marginBottom:i<catTotals.length-1?10:0}}>
                      <div style={{width:10,height:10,borderRadius:"50%",background:cat.color,flexShrink:0}}/>
                      <div style={{flex:1}}>
                        <div style={{fontSize:12,fontWeight:600,color:"#e8eaf0"}}>{cat.name}</div>
                        <div style={{height:3,background:"#1c2035",borderRadius:2,marginTop:4}}>
                          <div style={{height:3,background:cat.color,borderRadius:2,width:`${catGrand>0?(cat.total/catGrand*100):0}%`}}/>
                        </div>
                      </div>
                      <div style={{textAlign:"right"}}>
                        <div style={{fontSize:13,fontWeight:700,color:"#10b981"}}>{fmt(cat.total)}</div>
                        <div style={{fontSize:9,color:"#4a5170"}}>{catGrand>0?(cat.total/catGrand*100).toFixed(0):0}%</div>
                      </div>
                    </div>
                  ))}
                </div></div>
              );
            })()}
          </>
        )}

        {/* ── BY MONTH TAB ── */}
        {tab==="months" && (
          <>
            {selMonth && monthDetail ? (
              <>
                <button onClick={()=>setSelMonth(null)} style={{...S.btnBk, marginBottom:12}}>← All Months</button>
                <div style={{...S.card,border:`1px solid #f0b42930`}}><div style={S.cp}>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:4}}>
                    <div style={{fontSize:18,fontWeight:800,color:"#fff"}}>{monthName(selMonth)} {currentYear}</div>
                    <div style={{fontSize:20,fontWeight:800,color:"#f0b429"}}>{fmt(monthDetail.total)}</div>
                  </div>
                  <div style={{fontSize:12,color:"#4a5170"}}>{monthDetail.count} invoice{monthDetail.count!==1?"s":""} · avg {fmt(monthDetail.count?monthDetail.total/monthDetail.count:0)}</div>
                </div></div>

                {/* Group by builder within month */}
                {builders.filter(b=>monthDetail.invoices.some(i=>i.builder===b.id)).map(b=>{
                  const bInvs = monthDetail.invoices.filter(i=>i.builder===b.id);
                  const bTotal = bInvs.reduce((s,i)=>s+i.amount,0);
                  return (
                    <div key={b.id}>
                      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"8px 0 6px"}}>
                        <div style={{display:"flex",alignItems:"center",gap:8}}>
                          <div style={{width:28,height:28,borderRadius:7,background:b.color+"18",display:"flex",alignItems:"center",justifyContent:"center"}}>
                            <span style={{fontSize:8,fontWeight:800,color:b.color}}>{b.prefix}</span>
                          </div>
                          <span style={{fontSize:13,fontWeight:600,color:"#e8eaf0"}}>{b.name}</span>
                        </div>
                        <span style={{fontSize:13,fontWeight:700,color:"#10b981"}}>{fmt(bTotal)}</span>
                      </div>
                      {bInvs.map(inv=>(
                        <div key={inv.id} style={{...S.card,marginLeft:36}}><div style={S.cp}>
                          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                            <div>
                              <div style={{fontSize:12,fontWeight:700,color:b.color,fontFamily:"monospace"}}>{inv.invoiceNum}</div>
                              <div style={{fontSize:11,color:"#9ca3bc",marginTop:1}}>{inv.address}</div>
                              <div style={{fontSize:10,color:"#4a5170",marginTop:1}}>Invoiced {inv.dateInvoiced} · Paid {inv.datePaid}</div>
                            </div>
                            <div style={{textAlign:"right"}}>
                              <div style={{fontSize:14,fontWeight:700,color:"#10b981"}}>{fmt(inv.amount)}</div>
                              <button onClick={()=>onResend(inv)} style={{marginTop:4,background:"none",border:"1px solid #1c2035",color:"#4a5170",borderRadius:6,padding:"3px 8px",fontSize:10,cursor:"pointer"}}>Resend</button>
                            </div>
                          </div>
                        </div></div>
                      ))}
                    </div>
                  );
                })}
              </>
            ) : (
              <>
                <div style={{fontSize:10,fontWeight:700,color:"#4a5170",letterSpacing:"0.12em",marginBottom:12}}>{currentYear} — ALL MONTHS</div>
                <div style={{display:"grid",gridTemplateColumns:isDesktop?"1fr 1fr 1fr":isTablet?"1fr 1fr":"1fr",gap:10}}>
                {monthlyData.filter(m=>m.total>0).map(m=>(
                  <div key={m.month} style={{...S.card,marginBottom:0,cursor:"pointer"}} onClick={()=>setSelMonth(m.month)}>
                    <div style={{...S.cp,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                      <div>
                        <div style={{fontSize:15,fontWeight:700,color:"#e8eaf0"}}>{m.label} {currentYear}</div>
                        <div style={{fontSize:11,color:"#4a5170",marginTop:2}}>{m.count} invoice{m.count!==1?"s":""} paid</div>
                        <div style={{display:"flex",gap:6,marginTop:6,flexWrap:"wrap"}}>
                          {builders.filter(b=>m.invoices.some(i=>i.builder===b.id)).map(b=>(
                            <span key={b.id} style={{fontSize:9,fontWeight:700,color:b.color,background:b.color+"15",padding:"2px 6px",borderRadius:100}}>{b.prefix}</span>
                          ))}
                        </div>
                      </div>
                      <div style={{textAlign:"right"}}>
                        <div style={{fontSize:18,fontWeight:800,color:"#10b981"}}>{fmt(m.total)}</div>
                        <div style={{fontSize:10,color:"#4a5170",marginTop:2}}>avg {fmt(m.total/m.count)}</div>
                        <span style={{color:"#4a5170",fontSize:14}}>›</span>
                      </div>
                    </div>
                  </div>
                ))}
                </div>
                {monthlyData.filter(m=>m.total===0).length>0&&(
                  <div style={{fontSize:11,color:"#2a2f45",textAlign:"center",padding:"8px 0"}}>
                    {monthlyData.filter(m=>m.total===0).map(m=>m.label).join(", ")} — no invoices paid
                  </div>
                )}
              </>
            )}
          </>
        )}

        {/* ── BY BUILDER TAB ── */}
        {tab==="builders" && (
          <>
            <div style={{fontSize:10,fontWeight:700,color:"#4a5170",letterSpacing:"0.12em",marginBottom:12}}>RANKED BY REVENUE — {currentYear}</div>
            <div style={{display:"grid",gridTemplateColumns:isDesktop?"1fr 1fr 1fr":isTablet?"1fr 1fr":"1fr",gap:10}}>
            {builderBreakdown.map((b,i)=>(
              <div key={b.id} style={{...S.card,marginBottom:0}}><div style={S.cp}>
                <div style={{display:"flex",alignItems:"center",gap:12,marginBottom:10}}>
                  <div style={{fontSize:16,fontWeight:800,color:"#2a2f45",width:20}}>#{i+1}</div>
                  <div style={{width:38,height:38,borderRadius:10,background:b.color+"18",display:"flex",alignItems:"center",justifyContent:"center"}}>
                    <span style={{fontSize:10,fontWeight:800,color:b.color}}>{b.prefix}</span>
                  </div>
                  <div style={{flex:1}}>
                    <div style={{fontSize:14,fontWeight:700,color:"#e8eaf0"}}>{b.name}</div>
                    <div style={{fontSize:11,color:"#4a5170"}}>{b.company}</div>
                  </div>
                  <div style={{fontSize:17,fontWeight:800,color:"#10b981"}}>{fmt(b.total)}</div>
                </div>
                <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:8}}>
                  <div style={{background:"#0a0c12",borderRadius:8,padding:"8px 10px",border:"1px solid #1c2035"}}>
                    <div style={{fontSize:9,color:"#4a5170",marginBottom:2}}>INVOICES</div>
                    <div style={{fontSize:15,fontWeight:700,color:"#e8eaf0"}}>{b.count}</div>
                  </div>
                  <div style={{background:"#0a0c12",borderRadius:8,padding:"8px 10px",border:"1px solid #1c2035"}}>
                    <div style={{fontSize:9,color:"#4a5170",marginBottom:2}}>AVG</div>
                    <div style={{fontSize:15,fontWeight:700,color:"#e8eaf0"}}>{fmt(b.avg)}</div>
                  </div>
                  <div style={{background:"#0a0c12",borderRadius:8,padding:"8px 10px",border:"1px solid #1c2035"}}>
                    <div style={{fontSize:9,color:"#4a5170",marginBottom:2}}>SHARE</div>
                    <div style={{fontSize:15,fontWeight:700,color:b.color}}>{ytd>0?(b.total/ytd*100).toFixed(0):0}%</div>
                  </div>
                </div>
                {/* Revenue bar */}
                <div style={{marginTop:10,height:4,background:"#1c2035",borderRadius:2}}>
                  <div style={{height:4,background:b.color,borderRadius:2,width:`${ytd>0?(b.total/ytd*100):0}%`,transition:"width 0.3s"}}/>
                </div>
              </div></div>
            ))}
            </div>
            {builderBreakdown.length===0&&<div style={{textAlign:"center",padding:"32px 0",color:"#4a5170",fontSize:13}}>No paid invoices this year yet</div>}
          </>
        )}

        {/* ── INVOICE LOG TAB ── */}
        {tab==="log" && (
          <LogTab builders={builders} paidYear={paidYear} ytd={ytd} onResend={onResend} currentYear={currentYear} fmt={fmt} S={S}/>
        )}

      </div>
    </div>
  );
}

function LogTab({builders, paidYear, ytd, onResend, currentYear, fmt, S}) {
  const [logFilter, setLogFilter] = useState("all");
  const [logSearch, setLogSearch] = useState("");

  const filtered = paidYear.filter(i => {
    const matchB = logFilter==="all" || i.builder===logFilter;
    const matchS = !logSearch || i.invoiceNum.toLowerCase().includes(logSearch.toLowerCase()) || i.address.toLowerCase().includes(logSearch.toLowerCase());
    return matchB && matchS;
  });
  const filteredTotal = filtered.reduce((s,i)=>s+i.amount,0);

  return (
          <>
            <div style={{fontSize:10,fontWeight:700,color:"#4a5170",letterSpacing:"0.12em",marginBottom:10}}>ALL PAID INVOICES — {currentYear}</div>
            <input value={logSearch} onChange={e=>setLogSearch(e.target.value)} placeholder="Search invoice # or address..." style={{...S.inp,marginBottom:10}}/>
            <div style={{display:"flex",gap:6,overflowX:"auto",paddingBottom:6,marginBottom:8}}>
              <button onClick={()=>setLogFilter("all")} style={{background:logFilter==="all"?"#f0b429":"#12151f",color:logFilter==="all"?"#0a0c12":"#9ca3bc",border:`1px solid ${logFilter==="all"?"#f0b429":"#1c2035"}`,borderRadius:100,padding:"5px 14px",fontSize:11,fontWeight:700,cursor:"pointer",whiteSpace:"nowrap",flexShrink:0}}>All</button>
              {builders.filter(b=>paidYear.some(i=>i.builder===b.id)).map(b=>(
                <button key={b.id} onClick={()=>setLogFilter(b.id)} style={{background:logFilter===b.id?b.color+"22":"#12151f",color:logFilter===b.id?b.color:"#9ca3bc",border:`1px solid ${logFilter===b.id?b.color+"44":"#1c2035"}`,borderRadius:100,padding:"5px 14px",fontSize:11,fontWeight:700,cursor:"pointer",whiteSpace:"nowrap",flexShrink:0}}>{b.prefix}</button>
              ))}
            </div>
            <div style={{fontSize:12,color:"#4a5170",marginBottom:10}}>{filtered.length} invoices · <span style={{color:"#10b981",fontWeight:700}}>{fmt(filteredTotal)}</span></div>
            {[...filtered].reverse().map((inv,i)=>{
              const b=builders.find(b=>b.id===inv.builder);
              if(!b) return null;
              return (
                <div key={inv.id||i} style={S.card}><div style={S.cp}>
                  <div style={{display:"flex",justifyContent:"space-between",marginBottom:8}}>
                    <div>
                      <div style={{fontSize:13,fontWeight:700,color:b.color,fontFamily:"monospace"}}>{inv.invoiceNum}</div>
                      <div style={{fontSize:12,color:"#9ca3bc",marginTop:2}}>{inv.address}</div>
                      <div style={{fontSize:11,color:"#4a5170",marginTop:1}}>Invoiced {inv.dateInvoiced} · Paid {inv.datePaid}</div>
                    </div>
                    <div style={{textAlign:"right"}}>
                      <div style={{fontSize:15,fontWeight:800,color:"#10b981"}}>{fmt(inv.amount)}</div>
                      <div style={{...S.tag(inv.isPaid?"#10b981":"#f0b429",inv.isPaid?"#10b98118":"#f0b42918"),display:"inline-block",marginTop:4}}>{inv.isPaid?"PAID ✓":"OUTSTANDING"}</div>
                    </div>
                  </div>
                  <button onClick={()=>onResend(inv)} style={{width:"100%",padding:"7px",background:"#1c2035",border:"none",color:"#9ca3bc",borderRadius:8,fontSize:11,fontWeight:600,cursor:"pointer"}}>📧 Resend Invoice</button>
                </div></div>
              );
            })}
          </>
  );
}


// ─── CONTRACTOR PAYMENTS ──────────────────────────────────────────────────────
const parsePayYear  = s => { const p=(s||"").split("/"); const y=p[2]||""; return y.length>2?parseInt(y):parseInt("20"+y)||0; };
const parsePayMonth = s => parseInt((s||"").split("/")[0])||0;

function ContractorsScreen({workers,payments,onAddWorker,onUpdateWorker,onRemoveWorker,onAddPayment,onDeletePayment,resetKey}) {
  const [view,setView]=useState("main"); // main | log | editWorker | addWorker
  const [selWorker,setSelWorker]=useState(null);
  useEffect(()=>{ setView("main"); setSelWorker(null); },[resetKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [form,setForm]=useState({worker:"",amount:"",date:todayStr(),notes:""});
  const [editName,setEditName]=useState("");
  const [newName,setNewName]=useState("");
  const [confirmDel,setConfirmDel]=useState(null);

  const now=new Date();
  const yearTotal=payments.filter(p=>parsePayYear(p.date)===now.getFullYear()).reduce((s,p)=>s+parseFloat(p.amount||0),0);
  const yearWorker=id=>payments.filter(p=>p.worker===id&&parsePayYear(p.date)===now.getFullYear()).reduce((s,p)=>s+parseFloat(p.amount||0),0);

  const addPayment=()=>{
    if(!form.amount||!form.worker)return;
    onAddPayment({id:Date.now(),...form});
    setForm({worker:form.worker,amount:"",date:todayStr(),notes:""});
    setView("main");
  };

  const saveEdit=()=>{
    if(!editName.trim())return;
    onUpdateWorker(selWorker.id, editName.trim());
    setView("main");
  };

  const addWorker=()=>{
    if(!newName.trim())return;
    const id="w"+Date.now();
    onAddWorker({id,name:newName.trim()});
    setNewName("");
    setView("main");
  };

  const removeWorker=id=>{
    onRemoveWorker(id);
    setConfirmDel(null);
    setView("main");
  };

  // Worker profile view
  if(view==="editWorker"&&selWorker) {
    const w = selWorker;
    const wPayments = [...payments].filter(p=>p.worker===w.id).reverse();
    const wYear = yearWorker(w.id);
    const now2 = new Date();
    const wMonth = payments.filter(p=>{
      if(p.worker!==w.id) return false;
      return parsePayMonth(p.date)===now2.getMonth()+1&&parsePayYear(p.date)===now2.getFullYear();
    }).reduce((s,p)=>s+parseFloat(p.amount||0),0);
    const wAll = payments.filter(p=>p.worker===w.id).reduce((s,p)=>s+parseFloat(p.amount||0),0);
    return (
      <div style={{paddingBottom:16}}>
        <div style={S.hdr}>
          <button style={S.btnBk} onClick={()=>setView("main")}>← Back</button>
          <div style={S.eye}>WORKER PROFILE</div>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
            <div style={S.ttl}>{w.name}</div>
            <button onClick={()=>setView("editName")} style={{background:"#1c2035",border:"none",color:"#9ca3bc",fontSize:12,padding:"6px 12px",borderRadius:8,cursor:"pointer"}}>Rename</button>
          </div>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:8,marginTop:14}}>
            <div style={{background:"#10b98115",borderRadius:10,padding:"10px 10px",border:"1px solid #10b98130",textAlign:"center"}}>
              <div style={{fontSize:9,fontWeight:700,color:"#10b981",letterSpacing:"0.1em",marginBottom:3}}>THIS MONTH</div>
              <div style={{fontSize:15,fontWeight:800,color:"#10b981"}}>{fmt(wMonth)}</div>
            </div>
            <div style={{background:"#3b82f615",borderRadius:10,padding:"10px 10px",border:"1px solid #3b82f630",textAlign:"center"}}>
              <div style={{fontSize:9,fontWeight:700,color:"#3b82f6",letterSpacing:"0.1em",marginBottom:3}}>THIS YEAR</div>
              <div style={{fontSize:15,fontWeight:800,color:"#3b82f6"}}>{fmt(wYear)}</div>
            </div>
            <div style={{background:"#f0b42915",borderRadius:10,padding:"10px 10px",border:"1px solid #f0b42930",textAlign:"center"}}>
              <div style={{fontSize:9,fontWeight:700,color:"#f0b429",letterSpacing:"0.1em",marginBottom:3}}>ALL TIME</div>
              <div style={{fontSize:15,fontWeight:800,color:"#f0b429"}}>{fmt(wAll)}</div>
            </div>
          </div>
        </div>
        <div style={{padding:"0 16px"}}>
          <button onClick={()=>{setForm({worker:w.id,amount:"",date:todayStr(),notes:""});setView("log");}} style={{...S.btnP,marginBottom:16}}>+ Log Payment for {w.name}</button>
          <div style={{fontSize:10,fontWeight:700,color:"#4a5170",letterSpacing:"0.12em",marginBottom:10}}>PAYMENT HISTORY</div>
          {wPayments.length===0&&<div style={{textAlign:"center",padding:"24px 0",color:"#4a5170",fontSize:13}}>No payments logged yet</div>}
          {wPayments.map(p=>(
            <div key={p.id} style={S.card}><div style={S.cp}>
              <div style={{display:"flex",justifyContent:"space-between"}}>
                <div>
                  <div style={{fontSize:13,fontWeight:600,color:"#e8eaf0"}}>{fmt(parseFloat(p.amount))}</div>
                  <div style={{fontSize:11,color:"#4a5170",marginTop:2}}>{p.date}{p.notes&&` · ${p.notes}`}</div>
                </div>
                <button onClick={()=>onDeletePayment(p.id)} style={{background:"none",border:"none",color:"#4a5170",fontSize:13,cursor:"pointer",padding:"0 4px"}}>✕</button>
              </div>
            </div></div>
          ))}
          <div style={{...S.div,margin:"16px 0"}}/>
          <button onClick={()=>setConfirmDel(w)} style={{...S.btnS,color:"#ef4444",border:"1px solid #ef444430"}}>Remove Worker</button>
        </div>
        {confirmDel&&(
          <ConfirmModal
            title={`Remove ${confirmDel.name}?`}
            message="This will also delete all payment records for this worker. This cannot be undone."
            confirmLabel="Remove"
            danger={true}
            onConfirm={()=>removeWorker(confirmDel.id)}
            onCancel={()=>setConfirmDel(null)}
          />
        )}
      </div>
    );
  }

  // Rename worker view
  if(view==="editName"&&selWorker) return (
    <div style={{paddingBottom:16}}>
      <div style={S.hdr}>
        <button style={S.btnBk} onClick={()=>setView("editWorker")}>← Back</button>
        <div style={S.eye}>WORKER</div>
        <div style={S.ttl}>Rename Worker</div>
      </div>
      <div style={{padding:"0 16px"}}>
        <div style={S.card}><div style={S.cp}>
          <div style={S.lbl}>WORKER NAME</div>
          <input value={editName} onChange={e=>setEditName(e.target.value)} placeholder="Enter name" style={S.inp} autoFocus/>
        </div></div>
        <button onClick={saveEdit} style={{...S.btnP,opacity:editName.trim()?1:0.35}}>Save Name</button>
      </div>
    </div>
  );

  // Add worker view
  if(view==="addWorker") return (
    <div style={{paddingBottom:16}}>
      <div style={S.hdr}>
        <button style={S.btnBk} onClick={()=>setView("main")}>← Back</button>
        <div style={S.eye}>WORKERS</div>
        <div style={S.ttl}>Add Worker</div>
      </div>
      <div style={{padding:"0 16px"}}>
        <div style={S.card}><div style={S.cp}>
          <div style={S.lbl}>WORKER NAME</div>
          <input value={newName} onChange={e=>setNewName(e.target.value)} placeholder="Enter full name" style={S.inp} autoFocus/>
        </div></div>
        <button onClick={addWorker} style={{...S.btnP,opacity:newName.trim()?1:0.35}}>Add Worker</button>
      </div>
    </div>
  );

  // Log payment view
  if(view==="log") return (
    <div style={{paddingBottom:16}}>
      <div style={S.hdr}>
        <button style={S.btnBk} onClick={()=>setView("main")}>← Back</button>
        <div style={S.eye}>CONTRACTOR PAYMENTS</div>
        <div style={S.ttl}>Log Payment</div>
      </div>
      <div style={{padding:"0 16px"}}>
        <div style={S.card}><div style={S.cp}>
          <div style={S.lbl}>WORKER</div>
          <select value={form.worker} onChange={e=>setForm(p=>({...p,worker:e.target.value}))} style={S.sel}>
            <option value="">Select worker...</option>
            {workers.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </div></div>
        <div style={S.card}><div style={S.cp}>
          <div style={S.lbl}>AMOUNT ($)</div>
          <input type="number" value={form.amount} onChange={e=>setForm(p=>({...p,amount:e.target.value}))} placeholder="0.00" style={S.inp}/>
        </div></div>
        <div style={S.card}><div style={S.cp}>
          <div style={S.lbl}>DATE</div>
          <input value={form.date} onChange={e=>setForm(p=>({...p,date:e.target.value}))} style={S.inp}/>
        </div></div>
        <div style={S.card}><div style={S.cp}>
          <div style={S.lbl}>NOTES (optional)</div>
          <input value={form.notes} onChange={e=>setForm(p=>({...p,notes:e.target.value}))} placeholder="Week of, job site, etc." style={S.inp}/>
        </div></div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
          <button onClick={()=>setView("main")} style={S.btnS}>Cancel</button>
          <button onClick={addPayment} style={{...S.btnP,opacity:(form.amount&&form.worker)?1:0.35}}>Save Payment</button>
        </div>
      </div>
    </div>
  );

  // Main view
  return (
    <div style={{paddingBottom:16}}>
      <div style={S.hdr}>
        <div style={S.eye}>CONTRACTOR PAYMENTS</div>
        <div style={S.ttl}>1099 Log</div>
        <div style={{fontSize:12,color:"#4a5170",marginTop:4}}>Track weekly cash payments</div>
        <div style={{background:"#f0b42915",borderRadius:12,padding:"12px 14px",marginTop:14,border:"1px solid #f0b42930"}}>
          <div style={{fontSize:10,fontWeight:700,color:"#f0b429",letterSpacing:"0.1em",marginBottom:4}}>THIS YEAR TOTAL</div>
          <div style={{fontSize:22,fontWeight:800,color:"#f0b429"}}>{fmt(yearTotal)}</div>
          <div style={{fontSize:11,color:"#4a5170",marginTop:2}}>{payments.length} payment{payments.length!==1?"s":""} logged</div>
        </div>
      </div>

      <div style={{padding:"0 16px"}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:10}}>
          <div style={{fontSize:10,fontWeight:700,color:"#4a5170",letterSpacing:"0.12em"}}>WORKERS</div>
          <button onClick={()=>setView("addWorker")} style={{background:"#f0b42918",border:"1px solid #f0b42930",color:"#f0b429",borderRadius:8,padding:"5px 12px",fontSize:12,fontWeight:700,cursor:"pointer"}}>+ Add</button>
        </div>

        {workers.map(w=>(
          <div key={w.id} style={{...S.card,cursor:"pointer"}} onClick={()=>{setSelWorker(w);setEditName(w.name);setView("editWorker");}}>
            <div style={{...S.cp,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <div>
                <div style={{fontSize:14,fontWeight:600,color:"#e8eaf0"}}>{w.name}</div>
                <div style={{fontSize:11,color:"#4a5170",marginTop:1}}>{payments.filter(p=>p.worker===w.id).length} payments logged</div>
              </div>
              <div style={{display:"flex",alignItems:"center",gap:12}}>
                <div style={{textAlign:"right"}}>
                  <div style={{fontSize:15,fontWeight:700,color:"#f0b429"}}>{fmt(yearWorker(w.id))}</div>
                  <div style={{fontSize:10,color:"#4a5170"}}>this year</div>
                </div>
                <span style={{color:"#4a5170",fontSize:16}}>›</span>
              </div>
            </div>
          </div>
        ))}

        <button onClick={()=>{setForm({worker:workers[0]?.id||"",amount:"",date:todayStr(),notes:""});setView("log");}} style={{...S.btnP,marginTop:4,marginBottom:16}}>+ Log Payment</button>

        {payments.length>0&&(
          <>
            <div style={{fontSize:10,fontWeight:700,color:"#4a5170",letterSpacing:"0.12em",marginBottom:10}}>RECENT PAYMENTS</div>
            {[...payments].reverse().map(p=>{
              const w=workers.find(w=>w.id===p.worker);
              return (
                <div key={p.id} style={S.card}><div style={S.cp}>
                  <div style={{display:"flex",justifyContent:"space-between"}}>
                    <div>
                      <div style={{fontSize:13,fontWeight:600,color:"#e8eaf0"}}>{w?.name||"Unknown"}</div>
                      <div style={{fontSize:11,color:"#4a5170",marginTop:2}}>{p.date}{p.notes&&` · ${p.notes}`}</div>
                    </div>
                    <div style={{fontSize:15,fontWeight:700,color:"#f0b429"}}>{fmt(parseFloat(p.amount))}</div>
                  </div>
                </div></div>
              );
            })}
          </>
        )}
      </div>
    </div>
  );
}


function BuilderForm({isEdit, selBId, builders, setBuilders, setBuilderNums, setFloorPlans, setView, S}) {
  const eb = isEdit ? builders.find(b=>b.id===selBId) : null;
  const [fd, setFd] = useState(isEdit && eb ? {...eb} : {name:"",company:"",email:"",prefix:"",startNum:"1"});
  const colorIdx = builders.length % BUILDER_COLORS.length;
  const save = () => {
    if(!fd.name||!fd.company||!fd.prefix) return;
    if(isEdit) {
      setBuilders(prev=>prev.map(b=>b.id===selBId?{...b,...fd}:b));
      setView("builderDetail");
    } else {
      const id = fd.name.toLowerCase().replace(/[^a-z0-9]/g,"_")+Date.now();
      const newB = {id,name:fd.name,company:fd.company,email:fd.email,prefix:fd.prefix.toUpperCase(),lastNum:parseInt(fd.startNum||1)-1,color:BUILDER_COLORS[colorIdx]};
      setBuilders(prev=>[...prev,newB]);
      setBuilderNums(prev=>({...prev,[id]:parseInt(fd.startNum||1)-1}));
      setFloorPlans(prev=>({...prev,[id]:[]}));
      setView("main");
    }
  };
  return (
    <div style={{paddingBottom:16}}>
      <div style={S.hdr}><button style={S.btnBk} onClick={()=>setView(isEdit?"builderDetail":"main")}>← Back</button><div style={S.eye}>SETTINGS</div><div style={S.ttl}>{isEdit?"Edit Builder":"Add Builder"}</div></div>
      <div style={{padding:"0 16px",display:"flex",flexDirection:"column",gap:12}}>
        <div style={S.card}><div style={S.cp}><div style={S.lbl}>BUILDER NAME</div><input value={fd.name||""} onChange={e=>setFd(p=>({...p,name:e.target.value}))} placeholder="e.g. Bryan" style={S.inp}/></div></div>
        <div style={S.card}><div style={S.cp}><div style={S.lbl}>COMPANY NAME (Bill To)</div><input value={fd.company||""} onChange={e=>setFd(p=>({...p,company:e.target.value}))} placeholder="e.g. Bryan Lagaly" style={S.inp}/></div></div>
        <div style={S.card}><div style={S.cp}><div style={S.lbl}>EMAIL</div><input value={fd.email||""} onChange={e=>setFd(p=>({...p,email:e.target.value}))} placeholder="e.g. billing@example.com" style={S.inp}/></div></div>
        <div style={S.card}><div style={S.cp}>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12}}>
            <div><div style={S.lbl}>PREFIX</div><input value={fd.prefix||""} onChange={e=>setFd(p=>({...p,prefix:e.target.value.toUpperCase()}))} placeholder="e.g. BL" style={S.inp}/></div>
            {!isEdit&&<div><div style={S.lbl}>START INVOICE #</div><input type="number" value={fd.startNum||"1"} onChange={e=>setFd(p=>({...p,startNum:e.target.value}))} placeholder="1" style={S.inp}/></div>}
          </div>
        </div></div>
        {!isEdit&&fd.prefix&&<div style={{...S.card,border:"1px solid #1c2035"}}><div style={S.cp}><div style={{fontSize:11,color:"#4a5170",marginBottom:4}}>First invoice will be:</div><div style={{fontSize:18,fontWeight:700,color:"#f0b429",fontFamily:"monospace"}}>{fd.prefix}{String(parseInt(fd.startNum||1)).padStart(3,"0")}</div></div></div>}
        <button onClick={save} style={{...S.btnP,opacity:(fd.name&&fd.company&&fd.prefix)?1:0.35}}>{isEdit?"Save Changes":"Add Builder"}</button>
      </div>
    </div>
  );
}

// ─── SETTINGS SCREEN ──────────────────────────────────────────────────────────

function SettingsScreen({builders,setBuilders,floorPlans,setFloorPlans,builderNums,setBuilderNums,prices,setPrices,onDeleteBuilder,toast,presets=LINE_ITEM_PRESETS,customPresets=[],saveCustomPreset,deleteCustomPreset,resetKey,categories=[],saveCategory,deleteCategory,savedAddresses=[],deleteAddress,updateAddress,rebuildAddresses}) {
  const w = useWindowWidth();
  const isTablet = w >= 768;
  const isDesktop = w >= 1024;
  const [view,setView]=useState("main");
  const [selBId,setSelBId]=useState(null);
  useEffect(()=>{ setView("main"); setSelBId(null); },[resetKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [editPlan,setEditPlan]=useState(null);
  const [planName,setPlanName]=useState("");
  const [planType,setPlanType]=useState("duplex");
  const [planItems,setPlanItems]=useState([]);
  const [confirmDeleteBuilder,setConfirmDeleteBuilder]=useState(false);
  const [showCopyModal,setShowCopyModal]=useState(false);
  const [copyFromId,setCopyFromId]=useState("");
  const [copySelIds,setCopySelIds]=useState(new Set());
  const [editingPreset,setEditingPreset]=useState(null);
  const [presetForm,setPresetForm]=useState({desc:"",item:"",unit:"job",price:0,inputType:"quantity",descTemplate:"",multiplyByUnits:true,priceInDescription:false,categoryId:"cat_other"});
  const [addrSearch, setAddrSearch] = useState("");
  const [editingAddr, setEditingAddr] = useState(null);
  const [confirmDelAddr, setConfirmDelAddr] = useState(null);
  const [editingCategory, setEditingCategory] = useState(null);
  const [catForm, setCatForm] = useState({id:"",name:"",color:"#64748b",order:99,defaults:{inputType:"quantity",unit:"job",multiplyByUnits:true,priceInDescription:false,descTemplate:""}});
  const [confirmDelCat, setConfirmDelCat] = useState(null);

  const selBuilder=builders.find(b=>b.id===selBId);

  const addPI=()=>setPlanItems([...planItems,{desc:presets[0].desc,unit:presets[0].unit,qty:"",price:presets[0].price,inputType:presets[0].inputType||"quantity"}]);
  const updPI=(idx,f,v)=>{
    const u=[...planItems];
    if(f==="isCustom"){
      if(v) u[idx]={...u[idx],isCustom:true,desc:"",unit:"job",inputType:"quantity"};
      else { const p=presets[0]; u[idx]={...u[idx],isCustom:false,desc:p.desc,unit:p.unit,price:p.price,inputType:p.inputType||"quantity"}; }
    } else if(f==="desc"&&!u[idx].isCustom){
      const p=presets.find(p=>p.desc===v);
      u[idx]={...u[idx],desc:v,unit:p?.unit||"job",price:p?.price??0,inputType:p?.inputType||"quantity"};
    } else {
      u[idx]={...u[idx],[f]:v};
    }
    setPlanItems(u);
  };
  const delPI=idx=>setPlanItems(planItems.filter((_,i)=>i!==idx));

  const openAdd=()=>{setPlanName("");setPlanType("duplex");const p0=presets[0]||LINE_ITEM_PRESETS[0];setPlanItems([{desc:p0.desc,unit:p0.unit,qty:"",price:p0.price,inputType:p0.inputType||"quantity"}]);setEditPlan(null);setView("editPlan");};
  const openEdit=p=>{setPlanName(p.name);setPlanType(p.type);setPlanItems(p.items.map(i=>({...i,qty:String(i.qty)})));setEditPlan(p);setView("editPlan");};
  const savePlan=()=>{
    const items=planItems.filter(i=>i.desc&&((i.inputType||"quantity")!=="quantity"||i.qty)).map(i=>({...i,qty:parseFloat(i.qty||0)}));
    if(!planName||items.length===0)return;
    setFloorPlans(prev=>{
      const curr=[...(prev[selBId]||[])];
      if(editPlan){const idx=curr.findIndex(p=>p.id===editPlan.id);if(idx>-1)curr[idx]={...editPlan,name:planName,type:planType,items};}
      else curr.push({id:Date.now().toString(),name:planName,type:planType,items});
      return{...prev,[selBId]:curr};
    });
    setView("builder");
  };
  const delPlan=pid=>setFloorPlans(prev=>({...prev,[selBId]:(prev[selBId]||[]).filter(p=>p.id!==pid)}));

  if(view==="builderDetail") {
    const b = builders.find(b=>b.id===selBId);
    if(!b) return null;
    const plans = floorPlans[selBId]||[];
    return (
      <div style={{paddingBottom:16}}>
        {confirmDeleteBuilder&&(
          <ConfirmModal
            title={`Delete ${b.name}?`}
            message={`Delete ${b.name}? Their floor plans will be removed. Existing invoices and payment history will remain for record keeping.`}
            confirmLabel="Delete Builder"
            danger={true}
            onConfirm={async()=>{await onDeleteBuilder(selBId);setConfirmDeleteBuilder(false);setView("main");}}
            onCancel={()=>setConfirmDeleteBuilder(false)}
          />
        )}
        <div style={S.hdr}>
          <button style={S.btnBk} onClick={()=>setView("main")}>← Back</button>
          <div style={S.eye}>BUILDER</div>
          <div style={S.ttl}>{b.name}</div>
          <div style={{fontSize:12,color:"#4a5170",marginTop:4}}>{b.company}</div>
        </div>
        <div style={{padding:"0 16px"}}>
          <div style={{fontSize:10,fontWeight:700,color:"#4a5170",letterSpacing:"0.12em",marginBottom:10}}>BUILDER INFO</div>
          <div style={S.card}><div style={S.cp}>
            <div style={{display:"grid",gridTemplateColumns:"1fr",gap:10}}>
              <div><div style={S.lbl}>NAME</div><div style={{fontSize:14,color:"#e8eaf0"}}>{b.name}</div></div>
              <div style={S.div}/>
              <div><div style={S.lbl}>COMPANY (BILL TO)</div><div style={{fontSize:14,color:"#e8eaf0"}}>{b.company}</div></div>
              <div style={S.div}/>
              <div><div style={S.lbl}>EMAIL</div><div style={{fontSize:13,color:"#e8eaf0"}}>{b.email||"—"}</div></div>
              <div style={S.div}/>
              <div><div style={S.lbl}>INVOICE PREFIX</div><div style={{fontSize:14,color:b.color,fontFamily:"monospace",fontWeight:700}}>{b.prefix}</div></div>
            </div>
          </div></div>
          <button onClick={()=>setView("editBuilder")} style={{...S.btnS,marginBottom:20}}>Edit Builder Info</button>

          {showCopyModal&&(
            <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.75)",zIndex:200,display:"flex",alignItems:"flex-end",justifyContent:"center"}} onClick={e=>{if(e.target===e.currentTarget){setShowCopyModal(false);setCopyFromId("");setCopySelIds(new Set());}}}>
              <div style={{background:"#0f1117",borderRadius:"16px 16px 0 0",padding:20,width:"100%",maxWidth:480,maxHeight:"80vh",overflowY:"auto"}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16}}>
                  <div style={{fontSize:14,fontWeight:700,color:"#e8eaf0"}}>Copy Floor Plan</div>
                  <button onClick={()=>{setShowCopyModal(false);setCopyFromId("");setCopySelIds(new Set());}} style={{background:"none",border:"none",color:"#4a5170",fontSize:18,cursor:"pointer"}}>✕</button>
                </div>
                <div style={{...S.lbl,marginBottom:6}}>COPY FROM</div>
                <select value={copyFromId} onChange={e=>{setCopyFromId(e.target.value);setCopySelIds(new Set());}} style={{...S.sel,marginBottom:16}}>
                  <option value="">Select a builder...</option>
                  {builders.filter(b=>b.id!==selBId).map(b=>(
                    <option key={b.id} value={b.id}>{b.name} ({(floorPlans[b.id]||[]).length} plans)</option>
                  ))}
                </select>
                {copyFromId&&(
                  <>
                    <div style={{...S.lbl,marginBottom:8}}>SELECT PLANS TO COPY</div>
                    {(floorPlans[copyFromId]||[]).length===0
                      ? <div style={{fontSize:13,color:"#4a5170",textAlign:"center",padding:"16px 0"}}>No floor plans for this builder</div>
                      : (floorPlans[copyFromId]||[]).map(p=>{
                          const sel=copySelIds.has(p.id);
                          return (
                            <div key={p.id} onClick={()=>{const s=new Set(copySelIds);sel?s.delete(p.id):s.add(p.id);setCopySelIds(s);}}
                              style={{...S.card,border:`1px solid ${sel?"#f0b429":"#1c2035"}`,background:sel?"#f0b42910":"#0f1117",cursor:"pointer",marginBottom:8}}>
                              <div style={S.cp}>
                                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                                  <div>
                                    <div style={{fontSize:13,fontWeight:600,color:sel?"#f0b429":"#e8eaf0"}}>{p.name}</div>
                                    <div style={{fontSize:11,color:"#4a5170",marginTop:2}}>{p.type} · {p.items.length} items</div>
                                  </div>
                                  <div style={{width:18,height:18,borderRadius:4,border:`2px solid ${sel?"#f0b429":"#4a5170"}`,background:sel?"#f0b429":"transparent",display:"flex",alignItems:"center",justifyContent:"center"}}>
                                    {sel&&<span style={{color:"#0a0c12",fontSize:12,fontWeight:800}}>✓</span>}
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })
                    }
                    {copySelIds.size>0&&(
                      <button onClick={()=>{
                        const srcPlans=(floorPlans[copyFromId]||[]).filter(p=>copySelIds.has(p.id));
                        const copies=srcPlans.map(p=>({...p,id:String(Date.now()+Math.random()),items:[...p.items]}));
                        setFloorPlans(prev=>({...prev,[selBId]:[...(prev[selBId]||[]),...copies]}));
                        const srcName=builders.find(b=>b.id===copyFromId)?.name||"";
                        toast&&toast(`Floor plan${copies.length>1?"s":""} copied from ${srcName}`);
                        setShowCopyModal(false);setCopyFromId("");setCopySelIds(new Set());
                      }} style={{...S.btnP,marginTop:8}}>
                        Copy {copySelIds.size} Plan{copySelIds.size>1?"s":""}
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:10}}>
            <div style={{fontSize:10,fontWeight:700,color:"#4a5170",letterSpacing:"0.12em"}}>FLOOR PLANS</div>
            <div style={{display:"flex",gap:8}}>
              {builders.filter(b=>b.id!==selBId).some(b=>(floorPlans[b.id]||[]).length>0)&&(
                <button onClick={()=>{setCopyFromId("");setCopySelIds(new Set());setShowCopyModal(true);}} style={{background:"#1c2035",border:"1px solid #2a3050",color:"#9ca3bc",borderRadius:8,padding:"5px 12px",fontSize:12,fontWeight:600,cursor:"pointer"}}>Copy from Builder</button>
              )}
              <button onClick={()=>{setPlanName("");setPlanType("duplex");setPlanItems([{desc:presets[0].desc,unit:presets[0].unit,qty:"",price:presets[0].price,inputType:presets[0].inputType||"quantity"}]);setEditPlan(null);setView("editPlan");}} style={{background:"#f0b42918",border:"1px solid #f0b42930",color:"#f0b429",borderRadius:8,padding:"5px 12px",fontSize:12,fontWeight:700,cursor:"pointer"}}>+ Add Plan</button>
            </div>
          </div>
          {plans.length===0&&<div style={{textAlign:"center",padding:"20px 0",color:"#4a5170",fontSize:13}}>No floor plans yet</div>}
          {plans.map(p=>(
            <div key={p.id} style={S.card}><div style={S.cp}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start"}}>
                <div style={{flex:1}}>
                  <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:4}}>
                    <div style={{fontSize:14,fontWeight:600,color:"#e8eaf0"}}>{p.name}</div>
                    <span style={S.tag(p.type==="duplex"?"#3b82f6":"#10b981",p.type==="duplex"?"#3b82f615":"#10b98115")}>{p.type.toUpperCase()}</span>
                  </div>
                  {p.items.map((it,i)=><div key={i} style={{fontSize:11,color:"#4a5170",marginTop:2}}>{it.desc} — {it.qty} {it.unit} @ ${it.price}</div>)}
                </div>
                <div style={{display:"flex",flexDirection:"column",gap:6,marginLeft:10}}>
                  <button onClick={()=>{setPlanName(p.name);setPlanType(p.type);setPlanItems(p.items.map(i=>({...i,qty:String(i.qty)})));setEditPlan(p);setView("editPlan");}} style={{background:"#1c2035",border:"none",color:"#9ca3bc",fontSize:11,padding:"5px 10px",borderRadius:8,cursor:"pointer"}}>Edit</button>
                  <button onClick={()=>setFloorPlans(prev=>({...prev,[selBId]:(prev[selBId]||[]).filter(fp=>fp.id!==p.id)}))} style={{background:"#ef444418",border:"1px solid #ef444430",color:"#ef4444",fontSize:11,padding:"5px 10px",borderRadius:8,cursor:"pointer"}}>Delete</button>
                </div>
              </div>
            </div></div>
          ))}

          <div style={{marginTop:32,paddingTop:16,borderTop:"1px solid #1c2035"}}>
            <button onClick={()=>setConfirmDeleteBuilder(true)} style={{width:"100%",padding:13,background:"#ef444418",border:"1px solid #ef444430",color:"#ef4444",borderRadius:12,fontSize:14,fontWeight:700,cursor:"pointer"}}>Delete Builder</button>
          </div>
        </div>
      </div>
    );
  }

    if(view==="editPlan") return (
    <div style={{paddingBottom:16}}>
      <div style={S.hdr}><button style={S.btnBk} onClick={()=>setView("builderDetail")}>← Back</button><div style={S.eye}>FLOOR PLAN</div><div style={S.ttl}>{editPlan?"Edit Plan":"New Floor Plan"}</div><div style={{fontSize:12,color:"#4a5170",marginTop:4}}>For {selBuilder?.name}</div></div>
      <div style={{padding:"0 16px"}}>
        <div style={S.card}><div style={S.cp}><div style={S.lbl}>PLAN NAME</div><input value={planName} onChange={e=>setPlanName(e.target.value)} placeholder="e.g. Newton, Rosemary, Taiga" style={S.inp}/></div></div>
        <div style={S.card}><div style={S.cp}>
          <div style={S.lbl}>TYPE</div>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
            {[["duplex","Duplex (×2)"],["house","House (×1)"]].map(([t,label])=>(
              <div key={t} onClick={()=>setPlanType(t)} style={{padding:"10px 12px",borderRadius:10,border:`1px solid ${planType===t?"#f0b429":"#1c2035"}`,background:planType===t?"#f0b42912":"#0a0c12",cursor:"pointer",textAlign:"center"}}>
                <div style={{fontSize:12,fontWeight:600,color:planType===t?"#f0b429":"#9ca3bc"}}>{label}</div>
              </div>
            ))}
          </div>
        </div></div>
        <div style={{fontSize:10,fontWeight:700,color:"#4a5170",letterSpacing:"0.1em",margin:"4px 0 8px"}}>LINE ITEMS (per unit)</div>
        {planItems.map((item,idx)=>(
          <div key={idx} style={S.card}><div style={S.cp}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8}}>
              <div style={{...S.lbl,marginBottom:0}}>ITEM {idx+1}</div>
              <div style={{display:"flex",gap:6,alignItems:"center"}}>
                <button onClick={()=>updPI(idx,"isCustom",false)} style={{background:!item.isCustom?"#f0b42920":"none",border:`1px solid ${!item.isCustom?"#f0b429":"#1c2035"}`,color:!item.isCustom?"#f0b429":"#4a5170",borderRadius:6,padding:"2px 8px",fontSize:10,cursor:"pointer"}}>Preset</button>
                <button onClick={()=>updPI(idx,"isCustom",true)} style={{background:item.isCustom?"#f0b42920":"none",border:`1px solid ${item.isCustom?"#f0b429":"#1c2035"}`,color:item.isCustom?"#f0b429":"#4a5170",borderRadius:6,padding:"2px 8px",fontSize:10,cursor:"pointer"}}>Custom</button>
                {planItems.length>1&&<button onClick={()=>delPI(idx)} style={{background:"none",border:"none",color:"#4a5170",fontSize:14,cursor:"pointer"}}>✕</button>}
              </div>
            </div>
            {item.isCustom
              ? <>
                  <input value={item.desc||""} onChange={e=>updPI(idx,"desc",e.target.value)} placeholder="Description (e.g. Tile Over 2 Showers)" style={{...S.inp,marginBottom:8}}/>
                  <div style={{display:"flex",gap:4,marginBottom:8}}>
                    {["SF","LF","job","hr"].map(u=>(
                      <button key={u} onClick={()=>updPI(idx,"unit",u)} style={{flex:1,padding:"5px 0",background:item.unit===u?"#f0b42920":"#0a0c12",border:`1px solid ${item.unit===u?"#f0b429":"#1c2035"}`,color:item.unit===u?"#f0b429":"#4a5170",borderRadius:6,fontSize:11,fontWeight:item.unit===u?700:400,cursor:"pointer"}}>{u}</button>
                    ))}
                  </div>
                </>
              : <select value={item.desc} onChange={e=>updPI(idx,"desc",e.target.value)} style={{...S.sel,marginBottom:8}}>
                  {categories.length>0 ? (
                    categories.map(cat=>{
                      const catItems=presets.filter(p=>(p.categoryId||"cat_other")===cat.id);
                      if(!catItems.length) return null;
                      return <optgroup key={cat.id} label={cat.name}>{catItems.map(p=><option key={p.desc} value={p.desc}>{p.desc}</option>)}</optgroup>;
                    })
                  ) : presets.map(p=><option key={p.desc} value={p.desc}>{p.desc}</option>)}
                </select>
            }
            <div style={{display:"grid",gridTemplateColumns:`${(item.inputType||"quantity")==="quantity"?"1fr ":""}1fr`,gap:8}}>
              {(item.inputType||"quantity")==="quantity"&&<div><div style={{...S.lbl,fontSize:9}}>QTY PER UNIT</div><input type="number" value={item.qty} onChange={e=>updPI(idx,"qty",e.target.value)} placeholder="0" style={S.inp}/></div>}
              <div><div style={{...S.lbl,fontSize:9}}>PRICE ($)</div><input type="number" value={item.price} onChange={e=>updPI(idx,"price",e.target.value)} style={S.inp}/></div>
            </div>
          </div></div>
        ))}
        <button onClick={addPI} style={{width:"100%",padding:12,background:"none",color:"#f0b429",borderRadius:12,border:"1px dashed #f0b42944",fontSize:13,fontWeight:600,cursor:"pointer",marginBottom:12}}>+ Add Item</button>
        <button onClick={savePlan} style={{...S.btnP,opacity:planName&&planItems.some(i=>i.qty||(i.inputType||"quantity")!=="quantity")?1:0.35}}>Save Floor Plan</button>
      </div>
    </div>
  );

  if(view==="builder"&&selBuilder) return (
    <div style={{paddingBottom:16}}>
      <div style={S.hdr}><button style={S.btnBk} onClick={()=>setView("main")}>← Back</button><div style={S.eye}>FLOOR PLANS</div><div style={S.ttl}>{selBuilder.name}</div></div>
      <div style={{padding:"0 16px"}}>
        {(floorPlans[selBId]||[]).length===0&&<div style={{textAlign:"center",padding:"32px 0",color:"#4a5170",fontSize:14}}>No floor plans yet</div>}
        {(floorPlans[selBId]||[]).map(p=>(
          <div key={p.id} style={S.card}><div style={S.cp}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start"}}>
              <div>
                <div style={{fontSize:14,fontWeight:600,color:"#e8eaf0"}}>{p.name}</div>
                <div style={{display:"flex",gap:8,marginTop:4}}>
                  <span style={S.tag(p.type==="duplex"?"#3b82f6":"#10b981",p.type==="duplex"?"#3b82f615":"#10b98115")}>{p.type.toUpperCase()}</span>
                  <span style={{fontSize:10,color:"#4a5170"}}>{p.items.length} items</span>
                </div>
                {p.items.map((it,i)=><div key={i} style={{fontSize:11,color:"#4a5170",marginTop:3}}>{it.desc} — {it.qty} {it.unit} @ ${it.price}</div>)}
              </div>
              <div style={{display:"flex",flexDirection:"column",gap:6}}>
                <button onClick={()=>openEdit(p)} style={{background:"#1c2035",border:"none",color:"#9ca3bc",fontSize:11,padding:"5px 10px",borderRadius:8,cursor:"pointer"}}>Edit</button>
                <button onClick={()=>delPlan(p.id)} style={{background:"#ef444418",border:"1px solid #ef444430",color:"#ef4444",fontSize:11,padding:"5px 10px",borderRadius:8,cursor:"pointer"}}>Delete</button>
              </div>
            </div>
          </div></div>
        ))}
        <button onClick={openAdd} style={{...S.btnP,marginTop:8}}>+ Add Floor Plan</button>
      </div>
    </div>
  );

  if(view==="addBuilder") return <BuilderForm isEdit={false} builders={builders} setBuilders={setBuilders} setBuilderNums={setBuilderNums} setFloorPlans={setFloorPlans} setView={setView} S={S}/>;
  if(view==="editBuilder") return <BuilderForm isEdit={true} selBId={selBId} builders={builders} setBuilders={setBuilders} setBuilderNums={setBuilderNums} setFloorPlans={setFloorPlans} setView={setView} S={S}/>;

  if(view==="managePresets") return (
    <div style={{paddingBottom:16}}>
      <div style={S.hdr}><button style={S.btnBk} onClick={()=>setView("main")}>← Back</button><div style={S.eye}>SETTINGS</div><div style={S.ttl}>Line Item Presets</div></div>
      <div style={{padding:"0 16px"}}>
        {[...customPresets].sort((a,b)=>(a.order??999)-(b.order??999)).map(p=>(
          <div key={p.id} style={S.card}><div style={S.cp}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start"}}>
              <div style={{flex:1}}>
                <div style={{fontSize:13,fontWeight:600,color:"#e8eaf0"}}>{p.desc}</div>
                <div style={{fontSize:11,color:"#4a5170",marginTop:1}}>{p.item} · {p.inputType||"quantity"} · ${p.price}</div>
                {p.descTemplate&&<div style={{fontSize:10,color:"#4a5170",marginTop:2,fontStyle:"italic"}}>"{p.descTemplate}"</div>}
              </div>
              <div style={{display:"flex",gap:6,marginLeft:10}}>
                <button onClick={()=>{setEditingPreset(p);setPresetForm({desc:p.desc,item:p.item||"",unit:p.unit||"job",price:p.price||0,inputType:p.inputType||"quantity",descTemplate:p.descTemplate||"",multiplyByUnits:p.multiplyByUnits??true,priceInDescription:p.priceInDescription||false,categoryId:p.categoryId||"cat_other"});setView("editPreset");}} style={{background:"#1c2035",border:"none",color:"#9ca3bc",fontSize:11,padding:"5px 10px",borderRadius:8,cursor:"pointer"}}>Edit</button>
                <button onClick={()=>deleteCustomPreset&&deleteCustomPreset(p.id)} style={{background:"#ef444418",border:"1px solid #ef444430",color:"#ef4444",fontSize:11,padding:"5px 10px",borderRadius:8,cursor:"pointer"}}>Delete</button>
              </div>
            </div>
          </div></div>
        ))}
        <button onClick={()=>{setEditingPreset(null);setPresetForm({desc:"",item:"",unit:"job",price:0,inputType:"quantity",descTemplate:"",multiplyByUnits:true,priceInDescription:false,categoryId:"cat_other"});setView("editPreset");}} style={{...S.btnS,marginTop:8}}>+ Add Preset</button>
      </div>
    </div>
  );

  if(view==="editPreset") return (
    <div style={{paddingBottom:16}}>
      <div style={S.hdr}><button style={S.btnBk} onClick={()=>setView("managePresets")}>← Back</button><div style={S.eye}>SETTINGS</div><div style={S.ttl}>{editingPreset?"Edit Preset":"New Preset"}</div></div>
      <div style={{padding:"0 16px"}}>
        {categories.length>0&&(
          <div style={S.card}><div style={S.cp}>
            <div style={S.lbl}>CATEGORY</div>
            <select value={presetForm.categoryId||"cat_other"} onChange={e=>{
              const cat=categories.find(c=>c.id===e.target.value);
              setPresetForm(prev=>({...prev,categoryId:e.target.value,inputType:cat?.defaults?.inputType||prev.inputType,unit:cat?.defaults?.unit||prev.unit,multiplyByUnits:cat?.defaults?.multiplyByUnits??prev.multiplyByUnits,descTemplate:cat?.defaults?.descTemplate||prev.descTemplate}));
            }} style={S.sel}>
              {categories.map(cat=><option key={cat.id} value={cat.id}>{cat.name}</option>)}
            </select>
          </div></div>
        )}
        <div style={S.card}><div style={S.cp}>
          <div style={S.lbl}>NAME / DESCRIPTION</div>
          <input value={presetForm.desc} onChange={e=>setPresetForm(prev=>({...prev,desc:e.target.value}))} placeholder="e.g. Tile Over 2 Showers" style={S.inp}/>
        </div></div>
        <div style={S.card}><div style={S.cp}>
          <div style={S.lbl}>ITEM LABEL (PDF ITEMS COLUMN)</div>
          <input value={presetForm.item} onChange={e=>setPresetForm(prev=>({...prev,item:e.target.value}))} placeholder="e.g. Tile, LVP Install, Other" style={S.inp}/>
        </div></div>
        <div style={S.card}><div style={S.cp}>
          <div style={{...S.lbl,marginBottom:8}}>UNIT</div>
          <div style={{display:"flex",gap:6}}>
            {["SF","LF","job","hr"].map(u=>(
              <button key={u} onClick={()=>setPresetForm(prev=>({...prev,unit:u}))} style={{flex:1,padding:"8px 0",background:presetForm.unit===u?"#f0b42920":"#0a0c12",border:`1px solid ${presetForm.unit===u?"#f0b429":"#1c2035"}`,color:presetForm.unit===u?"#f0b429":"#9ca3bc",borderRadius:8,fontSize:12,fontWeight:presetForm.unit===u?700:400,cursor:"pointer"}}>{u}</button>
            ))}
          </div>
        </div></div>
        <div style={S.card}><div style={S.cp}>
          <div style={S.lbl}>DEFAULT PRICE ($)</div>
          <input type="number" value={presetForm.price} onChange={e=>setPresetForm(prev=>({...prev,price:parseFloat(e.target.value)||0}))} style={S.inp}/>
        </div></div>
        <div style={S.card}><div style={S.cp}>
          <div style={S.lbl}>INPUT TYPE</div>
          <div style={{display:"flex",flexDirection:"column",gap:6}}>
            {[["quantity","Quantity","User enters qty — amount = qty × price × units"],["fixed","Fixed","Set price per unit, no qty input"],["manual_price","Manual Price","User types the dollar amount directly"]].map(([t,label,sub])=>(
              <div key={t} onClick={()=>setPresetForm(prev=>({...prev,inputType:t}))} style={{padding:"10px 12px",borderRadius:10,border:`1px solid ${presetForm.inputType===t?"#f0b429":"#1c2035"}`,background:presetForm.inputType===t?"#f0b42912":"#0a0c12",cursor:"pointer"}}>
                <div style={{fontSize:12,fontWeight:600,color:presetForm.inputType===t?"#f0b429":"#9ca3bc"}}>{label}</div>
                <div style={{fontSize:10,color:"#4a5170",marginTop:2}}>{sub}</div>
              </div>
            ))}
          </div>
        </div></div>
        <div style={S.card}><div style={S.cp}>
          <div style={S.lbl}>DESCRIPTION TEMPLATE (optional)</div>
          <input value={presetForm.descTemplate} onChange={e=>setPresetForm(prev=>({...prev,descTemplate:e.target.value}))} placeholder='e.g. "{qty} SQ FT on Slab @ {price}/SF"' style={S.inp}/>
          <div style={{fontSize:10,color:"#4a5170",marginTop:6}}>Use {"{qty}"} for quantity, {"{price}"} for rate. Leave blank to use description as-is.</div>
        </div></div>
        <div style={S.card}><div style={S.cp}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
            <div>
              <div style={{fontSize:13,fontWeight:600,color:"#e8eaf0"}}>Multiply by units</div>
              <div style={{fontSize:11,color:"#4a5170",marginTop:2}}>Double amount for duplex jobs</div>
            </div>
            <div onClick={()=>setPresetForm(prev=>({...prev,multiplyByUnits:!prev.multiplyByUnits}))} style={{width:44,height:24,borderRadius:12,background:presetForm.multiplyByUnits?"#f0b429":"#1c2035",cursor:"pointer",display:"flex",alignItems:"center",padding:"0 3px"}}>
              <div style={{width:18,height:18,borderRadius:"50%",background:"#fff",transform:presetForm.multiplyByUnits?"translateX(20px)":"translateX(0)",transition:"transform 0.2s"}}/>
            </div>
          </div>
        </div></div>
        <button onClick={async()=>{
          if(!presetForm.desc||!presetForm.item)return;
          const id=editingPreset?.id||("cp_"+Date.now());
          await saveCustomPreset?.({...editingPreset,...presetForm,id});
          setView("managePresets");
        }} style={{...S.btnP,opacity:presetForm.desc&&presetForm.item?1:0.35}}>
          {editingPreset?"Save Changes":"Add Preset"}
        </button>
      </div>
    </div>
  );

  if(view==="savedAddresses") return (
    <div style={{paddingBottom:16}}>
      <div style={S.hdr}><button style={S.btnBk} onClick={()=>setView("main")}>← Back</button><div style={S.eye}>SETTINGS</div><div style={S.ttl}>Saved Addresses</div></div>
      <div style={{padding:"0 16px"}}>
        {confirmDelAddr&&(
          <ConfirmModal
            title={`Remove "${confirmDelAddr.street}"?`}
            message={`Remove ${confirmDelAddr.street}, ${confirmDelAddr.city} from saved addresses?`}
            confirmLabel="Remove"
            danger={true}
            onConfirm={()=>{deleteAddress&&deleteAddress(confirmDelAddr.id);setConfirmDelAddr(null);if(editingAddr?.id===confirmDelAddr.id)setEditingAddr(null);}}
            onCancel={()=>setConfirmDelAddr(null)}
          />
        )}
        <input value={addrSearch} onChange={e=>setAddrSearch(e.target.value)} placeholder="Search addresses..." style={{...S.inp,marginBottom:12}}/>
        {[...savedAddresses].filter(a=>!addrSearch||a.street.toLowerCase().includes(addrSearch.toLowerCase())||a.city.toLowerCase().includes(addrSearch.toLowerCase())).sort((a,b)=>a.street.localeCompare(b.street)).map(addr=>(
          <div key={addr.id} style={S.card}><div style={S.cp}>
            {editingAddr?.id===addr.id ? (
              <>
                <div style={{marginBottom:8}}><div style={{...S.lbl,fontSize:9}}>STREET NAME</div><input value={editingAddr.street} onChange={e=>setEditingAddr(p=>({...p,street:e.target.value}))} style={S.inp}/></div>
                <div style={{marginBottom:8}}><div style={{...S.lbl,fontSize:9}}>CITY, STATE ZIP</div><input value={editingAddr.city} onChange={e=>setEditingAddr(p=>({...p,city:e.target.value}))} style={S.inp}/></div>
                <div style={{display:"flex",gap:8}}>
                  <button onClick={()=>{updateAddress&&updateAddress(editingAddr.id,editingAddr.street,editingAddr.city);setEditingAddr(null);}} style={{flex:1,padding:10,background:"#f0b429",color:"#0a0c12",border:"none",borderRadius:10,fontSize:13,fontWeight:700,cursor:"pointer"}}>Save</button>
                  <button onClick={()=>setEditingAddr(null)} style={{padding:"10px 16px",background:"none",border:"1px solid #1c2035",color:"#9ca3bc",borderRadius:10,fontSize:13,cursor:"pointer"}}>Cancel</button>
                </div>
              </>
            ) : (
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                <div>
                  <div style={{fontSize:13,fontWeight:600,color:"#e8eaf0"}}>{addr.street}</div>
                  <div style={{fontSize:11,color:"#4a5170",marginTop:1}}>{addr.city}</div>
                </div>
                <div style={{display:"flex",gap:6}}>
                  <button onClick={()=>setEditingAddr({...addr})} style={{background:"#1c2035",border:"none",color:"#9ca3bc",fontSize:11,padding:"5px 10px",borderRadius:8,cursor:"pointer"}}>Edit</button>
                  <button onClick={()=>setConfirmDelAddr(addr)} style={{background:"#ef444418",border:"1px solid #ef444430",color:"#ef4444",fontSize:11,padding:"5px 10px",borderRadius:8,cursor:"pointer"}}>Remove</button>
                </div>
              </div>
            )}
          </div></div>
        ))}
        {savedAddresses.length===0&&<div style={{textAlign:"center",padding:"32px 0",color:"#4a5170",fontSize:13}}>No saved addresses yet. They're added automatically when you send invoices.</div>}
        <button onClick={()=>rebuildAddresses&&rebuildAddresses()} style={{width:"100%",marginTop:16,padding:"12px 0",background:"#1c2035",border:"1px solid #2a3050",color:"#9ca3bc",borderRadius:12,fontSize:13,fontWeight:600,cursor:"pointer"}}>Rebuild from Invoices</button>
      </div>
    </div>
  );

  if(view==="manageCategories") return (
    <div style={{paddingBottom:16}}>
      <div style={S.hdr}><button style={S.btnBk} onClick={()=>setView("main")}>← Back</button><div style={S.eye}>SETTINGS</div><div style={S.ttl}>Categories</div></div>
      <div style={{padding:"0 16px"}}>
        {confirmDelCat&&(
          <ConfirmModal
            title={`Delete "${confirmDelCat.name}"?`}
            message={`Delete the ${confirmDelCat.name} category? This cannot be undone.`}
            confirmLabel="Delete"
            danger={true}
            onConfirm={()=>{deleteCategory&&deleteCategory(confirmDelCat.id);setConfirmDelCat(null);if(editingCategory?.id===confirmDelCat.id)setEditingCategory(null);}}
            onCancel={()=>setConfirmDelCat(null)}
          />
        )}
        {categories.map(cat=>(
          <div key={cat.id} style={S.card}><div style={S.cp}>
            {editingCategory?.id===cat.id ? (
              <>
                <div style={{marginBottom:8}}><div style={{...S.lbl,fontSize:9}}>NAME</div><input value={catForm.name} onChange={e=>setCatForm(p=>({...p,name:e.target.value}))} style={S.inp}/></div>
                <div style={{marginBottom:8}}>
                  <div style={{...S.lbl,fontSize:9}}>COLOR</div>
                  <div style={{display:"flex",flexWrap:"wrap",gap:6}}>
                    {["#3b82f6","#8b5cf6","#10b981","#f59e0b","#64748b","#ef4444","#f97316","#06b6d4","#ec4899","#14b8a6"].map(c=>(
                      <div key={c} onClick={()=>setCatForm(p=>({...p,color:c}))} style={{width:28,height:28,borderRadius:6,background:c,cursor:"pointer",border:`2px solid ${catForm.color===c?"#fff":"transparent"}`,opacity:catForm.color===c?1:0.6}}/>
                    ))}
                  </div>
                </div>
                <div style={{marginBottom:8}}>
                  <div style={{...S.lbl,fontSize:9}}>DEFAULT INPUT TYPE</div>
                  <div style={{display:"flex",gap:6}}>
                    {[["quantity","Qty"],["fixed","Fixed"],["manual_price","Manual"]].map(([t,label])=>(
                      <button key={t} onClick={()=>setCatForm(p=>({...p,defaults:{...p.defaults,inputType:t}}))} style={{flex:1,padding:"6px 0",background:catForm.defaults.inputType===t?"#f0b42920":"#0a0c12",border:`1px solid ${catForm.defaults.inputType===t?"#f0b429":"#1c2035"}`,color:catForm.defaults.inputType===t?"#f0b429":"#9ca3bc",borderRadius:8,fontSize:11,fontWeight:catForm.defaults.inputType===t?700:400,cursor:"pointer"}}>{label}</button>
                    ))}
                  </div>
                </div>
                <div style={{marginBottom:8}}>
                  <div style={{...S.lbl,fontSize:9}}>DEFAULT UNIT</div>
                  <div style={{display:"flex",gap:6}}>
                    {["SF","LF","job","hr"].map(u=>(
                      <button key={u} onClick={()=>setCatForm(p=>({...p,defaults:{...p.defaults,unit:u}}))} style={{flex:1,padding:"6px 0",background:catForm.defaults.unit===u?"#f0b42920":"#0a0c12",border:`1px solid ${catForm.defaults.unit===u?"#f0b429":"#1c2035"}`,color:catForm.defaults.unit===u?"#f0b429":"#9ca3bc",borderRadius:8,fontSize:11,fontWeight:catForm.defaults.unit===u?700:400,cursor:"pointer"}}>{u}</button>
                    ))}
                  </div>
                </div>
                <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:8}}>
                  <div style={{fontSize:12,color:"#e8eaf0"}}>Multiply by units (duplex ×2)</div>
                  <div onClick={()=>setCatForm(p=>({...p,defaults:{...p.defaults,multiplyByUnits:!p.defaults.multiplyByUnits}}))} style={{width:44,height:24,borderRadius:12,background:catForm.defaults.multiplyByUnits?"#f0b429":"#1c2035",cursor:"pointer",display:"flex",alignItems:"center",padding:"0 3px"}}>
                    <div style={{width:18,height:18,borderRadius:"50%",background:"#fff",transform:catForm.defaults.multiplyByUnits?"translateX(20px)":"translateX(0)",transition:"transform 0.2s"}}/>
                  </div>
                </div>
                <div style={{marginBottom:12}}><div style={{...S.lbl,fontSize:9}}>DEFAULT DESC TEMPLATE</div><input value={catForm.defaults.descTemplate} onChange={e=>setCatForm(p=>({...p,defaults:{...p.defaults,descTemplate:e.target.value}}))} placeholder='e.g. "{qty} SQ FT @ {price}/SF"' style={S.inp}/></div>
                <div style={{display:"flex",gap:8}}>
                  <button onClick={()=>{saveCategory&&saveCategory({...cat,...catForm,id:cat.id});setEditingCategory(null);}} style={{flex:1,padding:10,background:"#f0b429",color:"#0a0c12",border:"none",borderRadius:10,fontSize:13,fontWeight:700,cursor:"pointer"}}>Save</button>
                  <button onClick={()=>setEditingCategory(null)} style={{padding:"10px 16px",background:"none",border:"1px solid #1c2035",color:"#9ca3bc",borderRadius:10,fontSize:13,cursor:"pointer"}}>Cancel</button>
                </div>
              </>
            ) : (
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                <div style={{display:"flex",alignItems:"center",gap:10}}>
                  <div style={{width:12,height:12,borderRadius:"50%",background:cat.color,flexShrink:0}}/>
                  <div>
                    <div style={{fontSize:13,fontWeight:600,color:"#e8eaf0"}}>{cat.name}</div>
                    <div style={{fontSize:11,color:"#4a5170",marginTop:1}}>{cat.defaults?.inputType||"quantity"} · {cat.defaults?.unit||"job"}</div>
                  </div>
                </div>
                <div style={{display:"flex",gap:6}}>
                  <button onClick={()=>{setEditingCategory(cat);setCatForm({...cat});}} style={{background:"#1c2035",border:"none",color:"#9ca3bc",fontSize:11,padding:"5px 10px",borderRadius:8,cursor:"pointer"}}>Edit</button>
                  <button onClick={()=>setConfirmDelCat(cat)} style={{background:"#ef444418",border:"1px solid #ef444430",color:"#ef4444",fontSize:11,padding:"5px 10px",borderRadius:8,cursor:"pointer"}}>Delete</button>
                </div>
              </div>
            )}
          </div></div>
        ))}
        <button onClick={()=>{
          const newId="cat_"+Date.now();
          const newCat={id:newId,name:"New Category",color:"#64748b",order:categories.length+1,defaults:{inputType:"quantity",unit:"job",multiplyByUnits:true,priceInDescription:false,descTemplate:""}};
          setCatForm({...newCat});
          setEditingCategory(newCat);
          saveCategory&&saveCategory(newCat);
        }} style={{...S.btnS,marginTop:8}}>+ Add Category</button>
      </div>
    </div>
  );

  if(view==="prices") return (
    <div style={{paddingBottom:16}}>
      <div style={S.hdr}><button style={S.btnBk} onClick={()=>setView("main")}>← Back</button><div style={S.eye}>SETTINGS</div><div style={S.ttl}>Default Prices</div><div style={{fontSize:12,color:"#4a5170",marginTop:4}}>Applies to new invoices</div></div>
      <div style={{padding:"0 16px"}}>
        {presets.map(p=>(
          <div key={p.desc} style={S.card}><div style={S.cp}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <div><div style={{fontSize:13,fontWeight:600,color:"#e8eaf0"}}>{p.desc}</div><div style={{fontSize:11,color:"#4a5170",marginTop:1}}>{p.inputType||"quantity"} · {p.unit}</div></div>
              <div style={{display:"flex",alignItems:"center",gap:8}}>
                <span style={{fontSize:11,color:"#4a5170"}}>$</span>
                <input type="number" value={prices[p.desc]??p.price} onChange={e=>setPrices(prev=>({...prev,[p.desc]:parseFloat(e.target.value)||0}))} style={{...S.inp,width:80,textAlign:"right"}}/>
              </div>
            </div>
          </div></div>
        ))}
      </div>
    </div>
  );

  return (
    <div style={{paddingBottom:16}}>
      <div style={S.hdr}><div style={S.eye}>SETTINGS</div><div style={S.ttl}>Settings</div></div>
      <div style={{padding:"0 16px"}}>
        <div style={{fontSize:10,fontWeight:700,color:"#4a5170",letterSpacing:"0.12em",marginBottom:12}}>PRICING</div>
        <div style={{...S.card,cursor:"pointer"}} onClick={()=>setView("prices")}><div style={{...S.cp,display:"flex",justifyContent:"space-between",alignItems:"center"}}><div><div style={{fontSize:14,fontWeight:600,color:"#e8eaf0"}}>Default Prices</div><div style={{fontSize:11,color:"#4a5170",marginTop:1}}>LVP, tile, backsplash, trim rates</div></div><span style={{color:"#4a5170",fontSize:16}}>›</span></div></div>
        <div style={{fontSize:10,fontWeight:700,color:"#4a5170",letterSpacing:"0.12em",marginBottom:12,marginTop:16}}>CATEGORIES</div>
        <div style={{...S.card,cursor:"pointer"}} onClick={()=>setView("manageCategories")}><div style={{...S.cp,display:"flex",justifyContent:"space-between",alignItems:"center"}}><div><div style={{fontSize:14,fontWeight:600,color:"#e8eaf0"}}>Manage Categories</div><div style={{fontSize:11,color:"#4a5170",marginTop:1}}>{categories.length} categories</div></div><span style={{color:"#4a5170",fontSize:16}}>›</span></div></div>
        <div style={{fontSize:10,fontWeight:700,color:"#4a5170",letterSpacing:"0.12em",marginBottom:12,marginTop:16}}>LINE ITEMS</div>
        <div style={{...S.card,cursor:"pointer"}} onClick={()=>setView("managePresets")}><div style={{...S.cp,display:"flex",justifyContent:"space-between",alignItems:"center"}}><div><div style={{fontSize:14,fontWeight:600,color:"#e8eaf0"}}>Manage Line Items</div><div style={{fontSize:11,color:"#4a5170",marginTop:1}}>{customPresets.length} presets</div></div><span style={{color:"#4a5170",fontSize:16}}>›</span></div></div>
        <div style={{fontSize:10,fontWeight:700,color:"#4a5170",letterSpacing:"0.12em",marginBottom:12,marginTop:16}}>SAVED ADDRESSES</div>
        <div style={{...S.card,cursor:"pointer"}} onClick={()=>setView("savedAddresses")}><div style={{...S.cp,display:"flex",justifyContent:"space-between",alignItems:"center"}}><div><div style={{fontSize:14,fontWeight:600,color:"#e8eaf0"}}>Saved Addresses</div><div style={{fontSize:11,color:"#4a5170",marginTop:1}}>{savedAddresses.length} addresses</div></div><span style={{color:"#4a5170",fontSize:16}}>›</span></div></div>
        <div style={{fontSize:10,fontWeight:700,color:"#4a5170",letterSpacing:"0.12em",marginBottom:12,marginTop:16}}>BUILDERS</div>
        <div style={{display:"grid",gridTemplateColumns:isDesktop?"1fr 1fr 1fr":isTablet?"1fr 1fr":"1fr",gap:10}}>
        {builders.map(b=>{
          const cnt=(floorPlans[b.id]||[]).length;
          return (
            <div key={b.id} style={{...S.card,marginBottom:0,cursor:"pointer"}} onClick={()=>{setSelBId(b.id);setView("builderDetail");}}>
              <div style={{...S.cp,display:"flex",alignItems:"center",justifyContent:"space-between"}}>
                <div style={{display:"flex",alignItems:"center",gap:12}}>
                  <div style={{width:40,height:40,borderRadius:10,background:b.color+"18",display:"flex",alignItems:"center",justifyContent:"center"}}><span style={{fontSize:10,fontWeight:800,color:b.color}}>{b.prefix}</span></div>
                  <div>
                    <div style={{fontSize:14,fontWeight:600,color:"#e8eaf0"}}>{b.name}</div>
                    <div style={{fontSize:11,color:"#4a5170",marginTop:1}}>{b.company}</div>
                    <div style={{fontSize:10,color:"#4a5170",marginTop:1}}>{cnt} floor plan{cnt!==1?"s":""}</div>
                  </div>
                </div>
                <span style={{color:"#4a5170",fontSize:16}}>›</span>
              </div>
            </div>
          );
        })}
        </div>
        <button onClick={()=>setView("addBuilder")} style={{...S.btnS,marginBottom:8}}>+ Add New Builder</button>
      </div>
    </div>
  );
}

// ─── VIEW INVOICE MODAL ───────────────────────────────────────────────────────

function ViewInvoiceModal({inv,builder,onClose,onResend,onSave}) {
  const [confirm,setConfirm]=useState(false);
  const [editing,setEditing]=useState(false);
  const [editAddr,setEditAddr]=useState(inv.address||'');
  const [editCity,setEditCity]=useState(inv.city||'');
  const [editAmount,setEditAmount]=useState(inv.amount||0);
  const [editNotes,setEditNotes]=useState(inv.notes||'');
  const inpStyle={width:"100%",padding:"8px 12px",background:"#12151f",border:"1px solid #1c2035",borderRadius:8,color:"#e8eaf0",fontSize:13,outline:"none",boxSizing:"border-box"};
  return (
    <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.85)",zIndex:998,overflowY:"auto",padding:"20px 16px 100px"}}>
      {confirm&&<ConfirmModal title={`Resend ${inv.invoiceNum}?`} message={`Send to ${builder?.email}?`} confirmLabel="Send" onConfirm={()=>{setConfirm(false);onResend(inv);}} onCancel={()=>setConfirm(false)}/>}
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16,gap:8}}>
        <button onClick={onClose} style={{background:"#12151f",border:"1px solid #1c2035",color:"#9ca3bc",borderRadius:10,padding:"8px 16px",fontSize:13,cursor:"pointer"}}>← Close</button>
        <div style={{display:"flex",gap:8}}>
          <button onClick={()=>setEditing(e=>!e)} style={{background:editing?"#ef4444":"#3b82f6",border:"none",color:"#fff",borderRadius:10,padding:"8px 16px",fontSize:13,fontWeight:700,cursor:"pointer"}}>{editing?"Cancel":"✏️ Edit"}</button>
          <button onClick={()=>setConfirm(true)} style={{background:"#10b981",border:"none",color:"#fff",borderRadius:10,padding:"8px 16px",fontSize:13,fontWeight:700,cursor:"pointer"}}>📧 Resend</button>
        </div>
      </div>
      {editing&&(
        <div style={{background:"#12151f",border:"1px solid #1c2035",borderRadius:12,padding:"14px",marginBottom:12,display:"flex",flexDirection:"column",gap:10}}>
          <div>
            <div style={{fontSize:10,fontWeight:700,color:"#4a5170",marginBottom:4}}>ADDRESS</div>
            <input value={editAddr} onChange={e=>setEditAddr(e.target.value)} style={inpStyle}/>
          </div>
          <div>
            <div style={{fontSize:10,fontWeight:700,color:"#4a5170",marginBottom:4}}>CITY, STATE ZIP</div>
            <input value={editCity} onChange={e=>setEditCity(e.target.value)} style={inpStyle}/>
          </div>
          <div>
            <div style={{fontSize:10,fontWeight:700,color:"#4a5170",marginBottom:4}}>AMOUNT</div>
            <input type="number" value={editAmount} onChange={e=>setEditAmount(parseFloat(e.target.value)||0)} style={inpStyle}/>
          </div>
          <div>
            <div style={{fontSize:10,fontWeight:700,color:"#4a5170",marginBottom:4}}>NOTES</div>
            <textarea value={editNotes} onChange={e=>setEditNotes(e.target.value)} rows={2} style={{...inpStyle,resize:"vertical",fontFamily:"inherit"}}/>
          </div>
          <button onClick={async()=>{
            await onSave(inv,{address:editAddr,city:editCity,amount:editAmount,notes:editNotes});
            setEditing(false);
          }} style={{padding:"10px",background:"#10b981",border:"none",color:"#fff",borderRadius:10,fontSize:13,fontWeight:700,cursor:"pointer"}}>Save Changes</button>
        </div>
      )}
      <InvoiceCard inv={inv} builder={builder}/>
    </div>
  );
}

// ─── ROOT APP ─────────────────────────────────────────────────────────────────

export default function App() {
  const appW = useWindowWidth();
  const appIsTablet = appW >= 768;
  const appIsDesktop = appW >= 1024;
  const [unlocked,setUnlocked]=useState(false);
  const [screen,setScreen]=useState("home");
  const [resetKey,setResetKey]=useState(0);

  // ── core state (populated by Firestore on mount) ──
  const [builders,setBuilders]=useState([]);
  const [invoices,setInvoices]=useState([]);
  const [paid,setPaid]=useState([]);
  const [tBld,setTBld]=useState(null);
  const [floorPlans,setFloorPlans]=useState({});
  const [builderNums,setBuilderNums]=useState({});
  const [prices,setPrices]=useState({});
  const [workers,setWorkers]=useState([]);
  const [payments,setPayments]=useState([]);
  const [customPresets,setCustomPresets]=useState([]);
  const [savedAddresses,setSavedAddresses]=useState([]);
  const [categories,setCategories]=useState([]);
  // ── Per-collection loading flags (replace single dataLoaded boolean) ─────────
  // invoicesLoaded gates the splash screen — clears the moment the first
  // invoice snapshot fires (from cache or network). buildersLoaded and
  // financeLoaded fill in progressively; the app is already visible by then.
  const [invoicesLoaded, setInvoicesLoaded] = useState(false);
  const [buildersLoaded, setBuildersLoaded] = useState(false);
  const [financeLoaded, setFinanceLoaded] = useState(false);
  // Set to true when a 10-second per-collection fallback fires (no data arrived)
  const [invoicesError, setInvoicesError] = useState(false);
  const [buildersError, setBuildersError] = useState(false);
  const [financeError, setFinanceError] = useState(false);

  const syncReady = useRef(false); // true after background getDocs chain completes
  const savedBuilderIds = useRef(new Set()); // builders that already exist in Firestore

  const [toast,setToast]=useState(null);
  const [duplicateFrom,setDuplicateFrom]=useState(null);
  const [viewingInvoice,setViewingInvoice]=useState(null);

  // ── Firestore bootstrap ──────────────────────────────────────────────────────
  useEffect(() => {
    let unsubInvoices, unsubPaid;
    let invoiceFirstFired = false;
    let paidFirstFired = false;

    // ── Per-collection 10-second fallbacks ──────────────────────────────────────
    // If a collection's listener never fires (no network + empty cache),
    // unblock that section after 10 seconds so the rest of the app still works.
    const invoiceTimer = setTimeout(() => {
      if (!invoiceFirstFired) { setInvoicesLoaded(true); setInvoicesError(true); }
    }, 10000);
    const buildersTimer = setTimeout(() => {
      if (!syncReady.current) { setBuildersLoaded(true); setBuildersError(true); }
    }, 10000);
    const financeTimer = setTimeout(() => {
      if (!paidFirstFired) { setFinanceLoaded(true); setFinanceError(true); }
    }, 10000);

    // ── Invoice listener — starts immediately, gates the splash screen ──────────
    unsubInvoices = onSnapshot(
      collection(db, "invoices"),
      snap => {
        setInvoices(snap.docs.map(d => d.data()));
        if (!invoiceFirstFired) {
          invoiceFirstFired = true;
          clearTimeout(invoiceTimer);
          setInvoicesLoaded(true);
        }
      }
    );

    // ── Paid listener — starts immediately in background, no splash blocking ────
    unsubPaid = onSnapshot(
      collection(db, "paid"),
      snap => {
        setPaid(snap.docs.map(d => d.data()));
        if (!paidFirstFired) {
          paidFirstFired = true;
          clearTimeout(financeTimer);
          setFinanceLoaded(true);
        }
      }
    );

    // ── Background getDocs chain — builders, floor plans, prices, workers ────────
    // Runs concurrently with the listeners above. Does not block the splash screen.
    const loadBackground = async () => {
      try {
        const buildersSnap = await getDocs(collection(db,"builders"));

        if (buildersSnap.empty) {
          // ── First-ever launch: seed the database ──
          const batch = writeBatch(db);
          INIT_BUILDERS.forEach(b => batch.set(doc(db,"builders",b.id), b));
          INIT_ACTIVE.forEach(inv => batch.set(doc(db,"invoices",String(inv.id)), serializeInvoice(inv)));
          INIT_PAID.forEach(inv => batch.set(doc(db,"paid",String(inv.id)), inv));
          INIT_BUILDERS.forEach(b => batch.set(doc(db,"floorPlans",b.id), {plans:[]}));
          batch.set(doc(db,"prices","default"), Object.fromEntries(LINE_ITEM_PRESETS.map(p=>[p.desc,p.price])));
          batch.set(doc(db,"workers","w1"), {id:"w1",name:"Worker 1"});
          batch.set(doc(db,"workers","w2"), {id:"w2",name:"Worker 2"});
          await batch.commit();

          setBuilders(INIT_BUILDERS);
          savedBuilderIds.current = new Set(INIT_BUILDERS.map(b=>b.id));
          setBuilderNums(Object.fromEntries(INIT_BUILDERS.map(b=>[b.id,b.lastNum])));
          setFloorPlans(Object.fromEntries(INIT_BUILDERS.map(b=>[b.id,[]])));
          setPrices(Object.fromEntries(LINE_ITEM_PRESETS.map(p=>[p.desc,p.price])));
          setWorkers([{id:"w1",name:"Worker 1"},{id:"w2",name:"Worker 2"}]);
        } else {
          // ── Subsequent launch: load static collections ──
          const [fpSnap, priceDoc, workersSnap, paymentsSnap] = await Promise.all([
            getDocs(collection(db,"floorPlans")),
            getDoc(doc(db,"prices","default")),
            getDocs(collection(db,"workers")),
            getDocs(collection(db,"payments")),
          ]);

          const bList = buildersSnap.docs.map(d => d.data());
          setBuilders(bList);
          savedBuilderIds.current = new Set(bList.map(b=>b.id));
          setBuilderNums(Object.fromEntries(bList.map(b=>[b.id,b.lastNum])));

          const fp = {};
          fpSnap.docs.forEach(d => { fp[d.id] = d.data().plans || []; });
          setFloorPlans(fp);

          if (priceDoc.exists()) setPrices(priceDoc.data());
          if (!workersSnap.empty) setWorkers(workersSnap.docs.map(d => d.data()));
          setPayments(paymentsSnap.docs.map(d => d.data()));
        }

        // ── Line item presets ─────────────────────────────────────────────────
        const presetsSnap = await getDocs(collection(db,"lineItemPresets"));
        const hasBuiltIns = presetsSnap.docs.some(d => d.data().isBuiltIn);
        if (!hasBuiltIns) {
          const builtIns = LINE_ITEM_PRESETS.map((p,i)=>({
            id:`bi_${i}`, desc:p.desc, item:p.item, unit:p.unit, price:p.price,
            inputType:p.inputType, descTemplate:p.descTemplate, multiplyByUnits:p.multiplyByUnits,
            priceInDescription:p.priceInDescription, categoryId:p.categoryId||"cat_other", isBuiltIn:true, order:i,
          }));
          const customDefaults = presetsSnap.empty ? [
            {id:"cp_tile_2shower", desc:"Tile Over 2 Showers", item:"Tile", unit:"job", price:350, inputType:"quantity", descTemplate:"Tile over {qty} showers", multiplyByUnits:true, priceInDescription:false, categoryId:"cat_tile", isBuiltIn:false, order:11},
            {id:"cp_tile_1shower", desc:"Tile Over 1 Shower",  item:"Tile", unit:"job", price:175, inputType:"quantity", descTemplate:"Tile over 1 shower",      multiplyByUnits:true, priceInDescription:false, categoryId:"cat_tile", isBuiltIn:false, order:12},
          ] : [];
          const toSeed = [...builtIns, ...customDefaults];
          await Promise.all(toSeed.map(p => setDoc(doc(db,"lineItemPresets",p.id), p)));
          const existing = presetsSnap.empty ? [] : presetsSnap.docs.map(d => ({id:d.id,...d.data()}));
          setCustomPresets([...existing, ...toSeed]);
        } else {
          setCustomPresets(presetsSnap.docs.map(d => ({id:d.id,...d.data()})));
        }

        // ── Saved addresses ───────────────────────────────────────────────────
        const addrSnap = await getDocs(collection(db,"savedAddresses"));
        setSavedAddresses(addrSnap.docs.map(d => d.data()));

        // ── Line item categories ──────────────────────────────────────────────
        const catsSnap = await getDocs(collection(db,"lineItemCategories"));
        if (catsSnap.empty) {
          await Promise.all(DEFAULT_CATEGORIES.map(c => setDoc(doc(db,"lineItemCategories",c.id), c)));
          setCategories(DEFAULT_CATEGORIES);
        } else {
          setCategories(catsSnap.docs.map(d => d.data()).sort((a,b)=>(a.order??99)-(b.order??99)));
        }

        syncReady.current = true;
        clearTimeout(buildersTimer);
        setBuildersLoaded(true);
      } catch (e) {
        console.error("Background data load failed:", e);
        clearTimeout(buildersTimer);
        setBuildersLoaded(true);
        setBuildersError(true);
      }
    };

    loadBackground();
    return () => {
      unsubInvoices?.();
      unsubPaid?.();
      clearTimeout(invoiceTimer);
      clearTimeout(buildersTimer);
      clearTimeout(financeTimer);
    };
  }, []);

  // ── Write-back watchers for Settings-managed collections ────────────────────
  useEffect(() => {
    if (!syncReady.current || builders.length === 0) return;
    builders.forEach(b => {
      if (savedBuilderIds.current.has(b.id)) {
        // Save the builder's info but never its invoice counter: the copy held
        // here goes stale as invoices are created (on this device or another),
        // and writing it back rewound invoice numbers.
        const { lastNum, ...info } = b;
        setDoc(doc(db,"builders",b.id), info, { merge:true });
      } else {
        setDoc(doc(db,"builders",b.id), b); // brand-new builder: write everything once
        savedBuilderIds.current.add(b.id);
      }
    });
  }, [builders]);

  useEffect(() => {
    if (!syncReady.current) return;
    Object.entries(floorPlans).forEach(([id, plans]) => {
      setDoc(doc(db,"floorPlans",id), {plans});
    });
  }, [floorPlans]);

  useEffect(() => {
    if (!syncReady.current || Object.keys(prices).length === 0) return;
    setDoc(doc(db,"prices","default"), prices);
  }, [prices]);

  // ── Action functions (Firestore writes; listeners handle local state for real-time collections) ──

  const createInvoice = async (inv, builderId, newNum) => {
    await setDoc(doc(db,"invoices",String(inv.id)), serializeInvoice(inv));
    setBuilderNums(prev => ({...prev,[builderId]:newNum}));
    await updateDoc(doc(db,"builders",builderId), {lastNum:newNum});
    // Auto-save address — use the raw streetName field set in generate()
    if (inv.streetName && inv.city) saveAddress(inv.streetName, inv.city);
  };

  const markPaid = async (inv) => {
    const paidInv = {...inv, dateInvoiced:inv.date, datePaid:todayStr()};
    const {autoDetail:_a, receipts:_r, ...safePaid} = paidInv;
    await setDoc(doc(db,"paid",String(inv.id)), safePaid);
    await deleteDoc(doc(db,"invoices",String(inv.id)));
  };

  const deleteInvoice = async (inv) => {
    const builderId = inv.builder;
    const prevNum = builderNums[builderId] ?? 0;
    await deleteDoc(doc(db,"invoices",String(inv.id)));
    // Hand the number back only when the deleted invoice was the newest one for
    // this builder. Deleting an older invoice used to rewind the counter too,
    // which made the next new invoice reuse a number already in use.
    const b = builders.find(x => x.id === builderId);
    const invN = b ? parseInt(String(inv.invoiceNum||"").slice(b.prefix.length), 10) : NaN;
    if (invN !== prevNum || prevNum <= 0) return;
    const newNum = prevNum - 1;
    setBuilderNums(prev => ({...prev,[builderId]:newNum}));
    await updateDoc(doc(db,"builders",builderId), {lastNum:newNum});
  };

  const deleteBuilder = async (builderId) => {
    await deleteDoc(doc(db,"builders",builderId));
    await deleteDoc(doc(db,"floorPlans",builderId));
    savedBuilderIds.current.delete(builderId);
    setBuilders(prev => prev.filter(b => b.id !== builderId));
    setFloorPlans(prev => { const next={...prev}; delete next[builderId]; return next; });
    setBuilderNums(prev => { const next={...prev}; delete next[builderId]; return next; });
  };

  const addWorkerFn = async (worker) => {
    setWorkers(prev=>[...prev,worker]);
    await setDoc(doc(db,"workers",worker.id), worker);
  };

  const updateWorkerFn = async (id, name) => {
    setWorkers(prev=>prev.map(w=>w.id===id?{...w,name}:w));
    await updateDoc(doc(db,"workers",id), {name});
  };

  const removeWorkerFn = async (id) => {
    setWorkers(prev=>prev.filter(w=>w.id!==id));
    setPayments(prev=>prev.filter(p=>p.worker!==id));
    await deleteDoc(doc(db,"workers",id));
    const toDelete = payments.filter(p=>p.worker===id);
    await Promise.all(toDelete.map(p=>deleteDoc(doc(db,"payments",String(p.id)))));
  };

  const addPaymentFn = async (payment) => {
    setPayments(prev=>[...prev,payment]);
    await setDoc(doc(db,"payments",String(payment.id)), payment);
  };

  const deletePaymentFn = async (id) => {
    setPayments(prev=>prev.filter(p=>p.id!==id));
    await deleteDoc(doc(db,"payments",String(id)));
  };

  // ── Handlers ────────────────────────────────────────────────────────────────
  const showToast=msg=>{setToast(msg);setTimeout(()=>setToast(null),3500);};
  const handleDuplicate=inv=>{setDuplicateFrom(inv);setScreen("c1");};
  const handleViewInvoice=inv=>setViewingInvoice(inv);

  const sendInvoice = async (invoicesArg, builder, emailMessage='') => {
    const invoiceList = Array.isArray(invoicesArg) ? invoicesArg : [invoicesArg];
    const res = await fetch('/api/send-invoice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        invoices: invoiceList.map(inv => ({
          invoiceNum:     inv.invoiceNum,
          date:           inv.date || inv.dateInvoiced || '',
          address:        inv.address || '',
          city:           inv.city || '',
          jobType:        inv.jobType || 'duplex',
          amount:         inv.amount,
          lineItems:      inv.lineItems || [],
          notes:          inv.notes || '',
          builderName:    builder.name,
          builderCompany: builder.company,
          builderEmail:   builder.email,
          receiptUrls:    (inv.receipts||[]).filter(r=>!r.uploading&&!r.error).map(r=>r.url),
        })),
        builderEmail: builder.email,
        emailMessage: emailMessage || '',
      }),
    });
    if (!res.ok) {
      const { error } = await res.json().catch(() => ({ error: 'Unknown error' }));
      throw new Error(error || 'Send failed');
    }
  };

  const saveManualInvoice = async ({builderId, invoiceNum, address, city, date, jobType, amount, notes, status, datePaid}) => {
    const id = Date.now();
    const inv = {id, builder:builderId, invoiceNum, address:address+(city?" · "+city:""), city, jobType, amount:parseFloat(amount)||0, date, notes, lineItems:[], floorPlan:null};
    if (status === "paid") {
      await setDoc(doc(db,"paid",String(id)), {...inv, dateInvoiced:date, datePaid});
    } else {
      await setDoc(doc(db,"invoices",String(id)), inv);
    }
    const b = builders.find(b=>b.id===builderId);
    if (b) {
      const numPart = parseInt(invoiceNum.replace(b.prefix,""))||0;
      const curNum = builderNums[builderId]??0;
      if (numPart > curNum) {
        setBuilderNums(prev=>({...prev,[builderId]:numPart}));
        await updateDoc(doc(db,"builders",builderId),{lastNum:numPart});
      }
    }
  };

  const handleSaveInvoice = async (inv, updates) => {
    const id = String(inv.id);
    const isPaid = paid.some(p => String(p.id) === id);
    const collName = isPaid ? "paid" : "invoices";
    await updateDoc(doc(db, collName, id), updates);
    showToast(`✓ ${inv.invoiceNum} updated`);
    setViewingInvoice(prev => prev ? {...prev, ...updates} : prev);
  };

  const handleResend = async (inv) => {
    const b = builders.find(b => b.id === inv.builder);
    if (!b) return;
    showToast(`Sending ${inv.invoiceNum}…`);
    try {
      await sendInvoice(inv, b);
      showToast(`✓ ${inv.invoiceNum} sent to ${b.email}`);
    } catch (e) {
      showToast(`Failed to send ${inv.invoiceNum}`);
    }
  };

  const allPresets = useMemo(()=>
    [...customPresets].sort((a,b)=>(a.order??999)-(b.order??999)).map(p=>({
      ...p,
      inputType: p.inputType||(p.flat?"fixed":(p.desc?.includes("Material")?"manual_price":"quantity")),
      descTemplate: p.descTemplate||p.autoDetailTemplate||"",
      multiplyByUnits: p.multiplyByUnits??true,
    }))
  ,[customPresets]);

  const saveCustomPreset = async (preset) => {
    const id = preset.id||("cp_"+Date.now());
    const data = {id, desc:preset.desc, item:preset.item||"Other", unit:preset.unit||"job", price:parseFloat(preset.price)||0, inputType:preset.inputType||"quantity", descTemplate:preset.descTemplate||"", multiplyByUnits:preset.multiplyByUnits??true, priceInDescription:preset.priceInDescription||false, categoryId:preset.categoryId||"cat_other", isBuiltIn:preset.isBuiltIn||false, order:preset.order??999};
    await setDoc(doc(db,"lineItemPresets",id), data);
    setCustomPresets(prev=>{const idx=prev.findIndex(p=>p.id===id);if(idx>-1){const n=[...prev];n[idx]=data;return n;}return [...prev,data];});
  };

  const deleteCustomPreset = async (id) => {
    await deleteDoc(doc(db,"lineItemPresets",id));
    setCustomPresets(prev=>prev.filter(p=>p.id!==id));
  };

  const saveAddress = async (street, city) => {
    if (!street || !city) return;
    const key = street.toLowerCase().replace(/[^a-z0-9]/g,"_")+"_"+city.toLowerCase().replace(/[^a-z0-9]/g,"_");
    const id = "addr_"+key.slice(0,40);
    setSavedAddresses(prev => {
      if (prev.some(a => a.id===id)) return prev;
      const addr = {id, street, city};
      setDoc(doc(db,"savedAddresses",id), addr);
      return [...prev, addr];
    });
  };

  const deleteAddress = async (id) => {
    await deleteDoc(doc(db,"savedAddresses",id));
    setSavedAddresses(prev => prev.filter(a => a.id!==id));
  };

  const updateAddress = async (id, street, city) => {
    const addr = {id, street, city};
    await setDoc(doc(db,"savedAddresses",id), addr);
    setSavedAddresses(prev => prev.map(a => a.id===id ? addr : a));
  };

  const rebuildAddresses = async () => {
    const existingSnap = await getDocs(collection(db,"savedAddresses"));
    await Promise.all(existingSnap.docs.map(d => deleteDoc(doc(db,"savedAddresses",d.id))));
    setSavedAddresses([]);
    const [invSnap, paidSnap] = await Promise.all([
      getDocs(collection(db,"invoices")),
      getDocs(collection(db,"paid"))
    ]);
    const allInvs = [...invSnap.docs.map(d=>d.data()), ...paidSnap.docs.map(d=>d.data())];
    const seen = new Set();
    for (const inv of allInvs) {
      const city = inv.city || '';
      if (!city) continue;
      let street = inv.streetName || '';
      if (!street) {
        const main = (inv.address||'').split(' · ')[0].trim();
        if (!main) continue;
        const words = main.split(' ');
        const si = words.findIndex(w => /^[a-zA-Z]/.test(w));
        if (si === -1) continue;
        street = words.slice(si).join(' ');
      }
      if (!street) continue;
      const key = street.toLowerCase()+'|'+city.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const idKey = street.toLowerCase().replace(/[^a-z0-9]/g,"_")+"_"+city.toLowerCase().replace(/[^a-z0-9]/g,"_");
      const id = "addr_"+idKey.slice(0,40);
      const addr = {id, street, city};
      await setDoc(doc(db,"savedAddresses",id), addr);
      setSavedAddresses(prev => [...prev, addr]);
    }
  };

  const saveCategory = async (cat) => {
    await setDoc(doc(db,"lineItemCategories",cat.id), cat);
    setCategories(prev => {
      const idx = prev.findIndex(c => c.id===cat.id);
      if (idx>-1) { const n=[...prev]; n[idx]=cat; return n; }
      return [...prev,cat].sort((a,b)=>(a.order??99)-(b.order??99));
    });
  };

  const deleteCategory = async (id) => {
    await deleteDoc(doc(db,"lineItemCategories",id));
    setCategories(prev => prev.filter(c => c.id!==id));
  };

  if(!unlocked) return <LockScreen onUnlock={()=>setUnlocked(true)}/>;

  // Splash clears the moment the invoice listener fires its first callback
  // (from IndexedDB cache or network). Everything else loads progressively.
  if(!invoicesLoaded) return (
    <div style={{minHeight:"100vh",background:"#0a0c12",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",fontFamily:"'DM Sans',sans-serif"}}>
      <style>{`@keyframes jcr-spin{to{transform:rotate(360deg)}}`}</style>
      <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet"/>
      <div style={{width:44,height:44,border:"3px solid #1c2035",borderTopColor:"#f0b429",borderRadius:"50%",animation:"jcr-spin 0.8s linear infinite",marginBottom:24}}/>
      <div style={{fontSize:11,fontWeight:700,color:"#f0b429",letterSpacing:"0.18em"}}>JCR FLOORING LLC</div>
      <div style={{fontSize:13,color:"#4a5170",marginTop:6}}>{invoicesError ? "Could not reach server — retrying…" : "Loading..."}</div>
    </div>
  );

  const viewingBuilder=viewingInvoice?builders.find(b=>b.id===viewingInvoice.builder):null;

  const screens={
    home:        <HomeScreen builders={builders} invoices={invoices} paid={paid} setScreen={setScreen} setTBld={setTBld}/>,
    c1:          <CreateScreen builders={builders} setScreen={setScreen} builderNums={builderNums} floorPlans={floorPlans} prices={prices} toast={showToast} duplicateFrom={duplicateFrom} onInvoiceCreated={createInvoice} onSendInvoice={sendInvoice} savedAddresses={savedAddresses} presets={allPresets} categories={categories}/>,
    tracker:     <TrackerScreen builders={builders} invoices={invoices} setScreen={setScreen} tBld={tBld} setTBld={setTBld} onDuplicate={handleDuplicate} onViewInvoice={handleViewInvoice} onMarkPaid={markPaid} onDeleteInvoice={deleteInvoice} onSaveManualInvoice={saveManualInvoice} resetKey={resetKey}/>,
    history:     <HistoryScreen builders={builders} invoices={invoices} paid={paid} onResend={handleResend} resetKey={resetKey} categories={categories} presets={allPresets}/>,
    contractors: <ContractorsScreen workers={workers} payments={payments} onAddWorker={addWorkerFn} onUpdateWorker={updateWorkerFn} onRemoveWorker={removeWorkerFn} onAddPayment={addPaymentFn} onDeletePayment={deletePaymentFn} resetKey={resetKey}/>,
    settings:    <SettingsScreen builders={builders} setBuilders={setBuilders} floorPlans={floorPlans} setFloorPlans={setFloorPlans} builderNums={builderNums} setBuilderNums={setBuilderNums} prices={prices} setPrices={setPrices} onDeleteBuilder={deleteBuilder} toast={showToast} presets={allPresets} customPresets={customPresets} saveCustomPreset={saveCustomPreset} deleteCustomPreset={deleteCustomPreset} resetKey={resetKey} categories={categories} saveCategory={saveCategory} deleteCategory={deleteCategory} savedAddresses={savedAddresses} deleteAddress={deleteAddress} updateAddress={updateAddress} rebuildAddresses={rebuildAddresses}/>,
  };

  // Tapping Tracker in the nav shows every builder; "View in tracker" from Home keeps its builder filter.
  const navSetScreen = s => { if(s==="c1") setDuplicateFrom(null); if(s==="tracker") setTBld(null); setScreen(s); setResetKey(k=>k+1); };

  return (
    <div style={S.app}>
      <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet"/>
      {appIsDesktop ? (
        <div style={{display:"flex",width:"100%",maxWidth:1100,minHeight:"100vh"}}>
          <SidebarNav screen={screen} setScreen={navSetScreen}/>
          <div style={{flex:1,minWidth:0,background:"#0a0c12",paddingBottom:24}}>
            {screens[screen]||screens.home}
          </div>
        </div>
      ) : (
        <div style={{...S.wrap, maxWidth: appIsTablet ? "100%" : 430}}>
          {screens[screen]||screens.home}
          <BottomNav screen={screen} setScreen={navSetScreen}/>
        </div>
      )}
      {viewingInvoice&&<ViewInvoiceModal inv={viewingInvoice} builder={viewingBuilder} onClose={()=>setViewingInvoice(null)} onResend={inv=>{handleResend(inv);setViewingInvoice(null);}} onSave={handleSaveInvoice}/>}
      {toast&&<div style={{position:"fixed",bottom:appIsDesktop?24:84,left:"50%",transform:"translateX(-50%)",background:"#10b981",color:"#fff",padding:"10px 22px",borderRadius:100,fontSize:13,fontWeight:700,zIndex:1000,whiteSpace:"nowrap",boxShadow:"0 4px 24px rgba(0,0,0,0.5)"}}>{toast}</div>}
    </div>
  );
}
