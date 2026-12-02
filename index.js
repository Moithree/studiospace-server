require("dotenv").config();
const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const jwt = require("jsonwebtoken");
const { MongoClient, ObjectId } = require("mongodb");

const app = express();
const port = process.env.PORT || 5000;
const isProd = process.env.NODE_ENV === "production";

app.use(
  cors({ origin: process.env.CLIENT_URL, credentials: true })
);
app.use(express.json());
app.use(cookieParser());

const client = new MongoClient(process.env.MONGODB_URI);
let events, joinedEvents;

const cookieOptions = {
  httpOnly: true,
  secure: isProd,
  sameSite: isProd ? "none" : "lax",
  maxAge: 7 * 24 * 60 * 60 * 1000,
};

const todayStr = () => new Date().toISOString().split("T")[0];

// JWT middleware: protected route-e eta lagbe
function verifyToken(req, res, next) {
  const token = req.cookies?.token;
  if (!token) return res.status(401).json({ message: "Unauthorized" });
  jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
    if (err) return res.status(401).json({ message: "Invalid token" });
    req.user = decoded; // { email }
    next();
  });
}

// validation helper (create ar update dutoy-te lagbe)
function validateEvent(b) {
  if (!b.title || b.title.trim().length < 5) return "Title must be at least 5 characters";
  if (!b.description || b.description.trim().length < 20) return "Description must be at least 20 characters";
  if (!b.eventType) return "Event type is required";
  if (!b.thumbnail || !/^https?:\/\/.+/i.test(b.thumbnail)) return "Valid thumbnail URL is required";
  if (!b.location || b.location.trim().length < 3) return "Location is required";
  if (!b.date || b.date < todayStr()) return "Event date must be in the future";
  return null;
}

async function run() {
  await client.connect();
  const db = client.db("socialEventsDB");
  events = db.collection("events");
  joinedEvents = db.collection("joinedEvents");

  // ---------- Auth ----------
  app.post("/api/jwt", (req, res) => {
    const { email } = req.body;
    if (!email) return res.status(400).json({ message: "Email required" });
    const token = jwt.sign({ email }, process.env.JWT_SECRET, { expiresIn: "7d" });
    res.cookie("token", token, cookieOptions).json({ success: true });
  });

  app.post("/api/logout", (req, res) => {
    res.clearCookie("token", { ...cookieOptions, maxAge: 0 }).json({ success: true });
  });

  // ---------- Public ----------
  // upcoming events (home-e ?limit=6 dibe)
  app.get("/api/events", async (req, res) => {
    const { limit, search, type } = req.query;
    const query = { date: { $gte: todayStr() } };
    if (type) query.eventType = type;
    if (search) query.title = { $regex: search, $options: "i" };

    let cursor = events.find(query).sort({ date: 1 });
    if (limit) cursor = cursor.limit(parseInt(limit));
    res.json(await cursor.toArray());
  });

  app.get("/api/events/:id", async (req, res) => {
    if (!ObjectId.isValid(req.params.id))
      return res.status(400).json({ message: "Invalid event id" });
    const event = await events.findOne({ _id: new ObjectId(req.params.id) });
    if (!event) return res.status(404).json({ message: "Event not found" });
    res.json(event);
  });

  // ---------- Protected ----------
  app.post("/api/events", verifyToken, async (req, res) => {
    const error = validateEvent(req.body);
    if (error) return res.status(400).json({ message: error });

    const { title, description, eventType, thumbnail, location, date } = req.body;
    const doc = {
      title: title.trim(),
      description: description.trim(),
      eventType,
      thumbnail,
      location: location.trim(),
      date,
      creatorEmail: req.user.email, // token theke, client-er kotha-y bishshash na
      createdAt: new Date(),
    };
    const result = await events.insertOne(doc);
    res.status(201).json({ insertedId: result.insertedId });
  });

  app.get("/api/my-events", verifyToken, async (req, res) => {
    res.json(
      await events.find({ creatorEmail: req.user.email }).sort({ date: 1 }).toArray()
    );
  });

  app.put("/api/events/:id", verifyToken, async (req, res) => {
    const error = validateEvent(req.body);
    if (error) return res.status(400).json({ message: error });

    const { title, description, eventType, thumbnail, location, date } = req.body;
    const result = await events.updateOne(
      { _id: new ObjectId(req.params.id), creatorEmail: req.user.email }, // nijer event hole-i update
      { $set: { title, description, eventType, thumbnail, location, date } }
    );
    if (result.matchedCount === 0)
      return res.status(403).json({ message: "Not allowed or event not found" });
    res.json({ success: true });
  });

  app.delete("/api/events/:id", verifyToken, async (req, res) => {
    const result = await events.deleteOne({
      _id: new ObjectId(req.params.id),
      creatorEmail: req.user.email,
    });
    if (result.deletedCount === 0)
      return res.status(403).json({ message: "Not allowed or event not found" });
    res.json({ success: true });
  });

  app.post("/api/events/:id/join", verifyToken, async (req, res) => {
    const event = await events.findOne({ _id: new ObjectId(req.params.id) });
    if (!event) return res.status(404).json({ message: "Event not found" });

    const already = await joinedEvents.findOne({
      eventId: req.params.id,
      userEmail: req.user.email,
    });
    if (already) return res.status(409).json({ message: "You already joined this event" });

    await joinedEvents.insertOne({
      eventId: req.params.id,
      userEmail: req.user.email,
      title: event.title,
      thumbnail: event.thumbnail,
      location: event.location,
      eventType: event.eventType,
      date: event.date,
      joinedAt: new Date(),
    });
    res.status(201).json({ success: true });
  });

  app.get("/api/joined-events", verifyToken, async (req, res) => {
    res.json(
      await joinedEvents.find({ userEmail: req.user.email }).sort({ date: 1 }).toArray()
    );
  });

  app.get("/", (req, res) => res.send("Server is running"));
  app.listen(port, () => console.log(`Server on ${port}`));
}
run().catch(console.error);