const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const jwt = require("jsonwebtoken");
const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");
require("dotenv").config();

const app = express();
const port = process.env.PORT || 5000;

const allowedOrigins = [
  "http://localhost:3000",
  process.env.CLIENT_URL,
].filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error("Not allowed by CORS"));
      }
    },
    credentials: true,
  })
);
app.use(express.json());
app.use(cookieParser());

const JWT_SECRET = process.env.JWT_SECRET || "studiospace_super_secret_key_2026";
const isProd = process.env.NODE_ENV === "production";

const cookieOptions = {
  httpOnly: true,
  secure: isProd,
  sameSite: isProd ? "none" : "lax",
  maxAge: 7 * 24 * 60 * 60 * 1000,
};

// Challenge 1: JWT Middleware
function verifyToken(req, res, next) {
  const token = req.cookies?.token;
  if (!token) {
    return res.status(401).json({ message: "Unauthorized access: Token missing" });
  }
  jwt.verify(token, JWT_SECRET, (err, decoded) => {
    if (err) {
      return res.status(401).json({ message: "Unauthorized access: Invalid token" });
    }
    req.user = decoded;
    next();
  });
}

const uri = process.env.MONGODB_URI;
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

async function run() {
  try {
    const db = client.db("studioSpaceDB");
    const studiosCollection = db.collection("studios");
    const bookingsCollection = db.collection("bookings");

    app.get("/", (req, res) => {
      res.send("StudioSpace Server is running smoothly!");
    });

    // Issue JWT HTTPOnly Cookie
    app.post("/api/jwt", (req, res) => {
      const { email, name } = req.body;
      if (!email) {
        return res.status(400).json({ message: "Email is required for token" });
      }
      const token = jwt.sign({ email, name: name || "" }, JWT_SECRET, {
        expiresIn: "7d",
      });
      res.cookie("token", token, cookieOptions).json({ success: true });
    });

    // Clear JWT Cookie
    app.post("/api/logout", (req, res) => {
      res
        .clearCookie("token", {
          httpOnly: true,
          secure: isProd,
          sameSite: isProd ? "none" : "lax",
        })
        .json({ success: true });
    });

    // ==================== STUDIOS CRUD ====================

    // Get all studios (supports ?category=... & ?limit=6 & ?search=...)
    app.get("/api/studios", async (req, res) => {
      try {
        const { category, limit, search } = req.query;
        const query = {};

        if (category && category !== "All") {
          query.category = category;
        }
        if (search) {
          query.$or = [
            { title: { $regex: search,$options: "i" } },
            { location: { $regex: search,$options: "i" } },
          ];
        }

        let cursor = studiosCollection.find(query).sort({ createdAt: -1 });
        if (limit) {
          cursor = cursor.limit(parseInt(limit, 10));
        }

        const result = await cursor.toArray();
        res.json(result);
      } catch (err) {
        res.status(500).json({ message: "Failed to fetch studios" });
      }
    });

    // Get logged-in owner's studios (/my-listings)
    app.get("/api/studios/my-listings", verifyToken, async (req, res) => {
      try {
        const result = await studiosCollection
          .find({ ownerEmail: req.user.email })
          .sort({ createdAt: -1 })
          .toArray();
        res.json(result);
      } catch (err) {
        res.status(500).json({ message: "Failed to fetch your studio listings" });
      }
    });

    // Get single studio details (/studios/[id])
    app.get("/api/studios/:id", async (req, res) => {
      try {
        const { id } = req.params;
        if (!ObjectId.isValid(id)) {
          return res.status(400).json({ message: "Invalid studio ID" });
        }
        const studio = await studiosCollection.findOne({ _id: new ObjectId(id) });
        if (!studio) {
          return res.status(404).json({ message: "Studio not found" });
        }
        res.json(studio);
      } catch (err) {
        res.status(500).json({ message: "Failed to fetch studio details" });
      }
    });

    // Create new studio (Private: /add-studio)
    app.post("/api/studios", verifyToken, async (req, res) => {
      try {
        const {
          title,
          category,
          hourlyRate,
          securityDeposit,
          maxCapacity,
          location,
          image,
          amenities,
          overview,
          ownerName,
        } = req.body;

        if (!title || !category || !hourlyRate || !location || !image || !overview) {
          return res.status(400).json({ message: "All required studio fields must be filled." });
        }

        const newStudio = {
          title: title.trim(),
          category,
          hourlyRate: Number(hourlyRate),
          securityDeposit: Number(securityDeposit || 0),
          maxCapacity: Number(maxCapacity || 1),
          location: location.trim(),
          image: image.trim(),
          amenities: Array.isArray(amenities) ? amenities : [],
          overview: overview.trim(),
          ownerEmail: req.user.email,
          ownerName: ownerName || req.user.name || "Verified Host",
          rating: 4.9,
          reviews: [
            {
              user: "Verified Creator",
              rating: 5,
              comment: "Clean acoustic environment, well-maintained lighting, and responsive host.",
            },
          ],
          createdAt: new Date(),
        };

        const result = await studiosCollection.insertOne(newStudio);
        res.status(201).json({ success: true, insertedId: result.insertedId });
      } catch (err) {
        res.status(500).json({ message: "Failed to create studio listing" });
      }
    });

    // Update studio (Private: /studios/edit/[id])
    app.patch("/api/studios/:id", verifyToken, async (req, res) => {
      try {
        const { id } = req.params;
        if (!ObjectId.isValid(id)) {
          return res.status(400).json({ message: "Invalid studio ID" });
        }

        const existing = await studiosCollection.findOne({ _id: new ObjectId(id) });
        if (!existing) {
          return res.status(404).json({ message: "Studio not found" });
        }
        if (existing.ownerEmail !== req.user.email) {
          return res.status(403).json({ message: "Forbidden: You can only update your own studio" });
        }

        const {
          title,
          category,
          hourlyRate,
          securityDeposit,
          maxCapacity,
          location,
          image,
          amenities,
          overview,
        } = req.body;

        const updatedDoc = {
          $set: {
            title: title?.trim() || existing.title,
            category: category || existing.category,
            hourlyRate: hourlyRate !== undefined ? Number(hourlyRate) : existing.hourlyRate,
            securityDeposit:
              securityDeposit !== undefined ? Number(securityDeposit) : existing.securityDeposit,
            maxCapacity: maxCapacity !== undefined ? Number(maxCapacity) : existing.maxCapacity,
            location: location?.trim() || existing.location,
            image: image?.trim() || existing.image,
            amenities: Array.isArray(amenities) ? amenities : existing.amenities,
            overview: overview?.trim() || existing.overview,
            updatedAt: new Date(),
          },
        };

        await studiosCollection.updateOne({ _id: new ObjectId(id) }, updatedDoc);
        res.json({ success: true, message: "Studio updated successfully" });
      } catch (err) {
        res.status(500).json({ message: "Failed to update studio" });
      }
    });

    // Delete studio (Private: /my-listings)
    app.delete("/api/studios/:id", verifyToken, async (req, res) => {
      try {
        const { id } = req.params;
        if (!ObjectId.isValid(id)) {
          return res.status(400).json({ message: "Invalid studio ID" });
        }

        const existing = await studiosCollection.findOne({ _id: new ObjectId(id) });
        if (!existing) {
          return res.status(404).json({ message: "Studio not found" });
        }
        if (existing.ownerEmail !== req.user.email) {
          return res.status(403).json({ message: "Forbidden: You can only delete your own studio" });
        }

        await studiosCollection.deleteOne({ _id: new ObjectId(id) });
        res.json({ success: true, message: "Studio deleted successfully" });
      } catch (err) {
        res.status(500).json({ message: "Failed to delete studio" });
      }
    });

    // ==================== BOOKINGS + DOUBLE-BOOKING PREVENTION ====================

    // Create Booking (Challenge 2: Check time overlap against "Confirmed" bookings)
    app.post("/api/bookings", verifyToken, async (req, res) => {
      try {
        const {
          studioId,
          studioTitle,
          studioImage,
          location,
          hourlyRate,
          bookingDate,
          startTime, // e.g., "10:00"
          endTime,   // e.g., "13:00"
          hours,
          totalPrice,
          notes,
        } = req.body;

        if (!studioId || !bookingDate || !startTime || !endTime) {
          return res.status(400).json({ message: "Date, start time, and end time are required." });
        }

        if (startTime >= endTime) {
          return res.status(400).json({ message: "End time must be after start time." });
        }

        // Challenge 2: Double-Booking Prevention against Confirmed bookings on same studio & date
        const conflict = await bookingsCollection.findOne({
          studioId,
          bookingDate,
          status: "Confirmed",
          $and: [
            { startTime: { $lt: endTime } },
            { endTime: { $gt: startTime } },
          ],
        });

        if (conflict) {
          return res.status(409).json({
            message: `Time slot conflict! This studio already has a Confirmed booking from ${conflict.startTime} to ${conflict.endTime} on ${bookingDate}.`,
          });
        }

        const newBooking = {
          studioId,
          studioTitle,
          studioImage,
          location,
          hourlyRate: Number(hourlyRate || 0),
          bookingDate,
          startTime,
          endTime,
          hours: Number(hours || 1),
          totalPrice: Number(totalPrice || 0),
          notes: notes || "",
          userEmail: req.user.email,
          userName: req.user.name || "Creator",
          status: "Pending",
          createdAt: new Date(),
        };

        const result = await bookingsCollection.insertOne(newBooking);
        res.status(201).json({ success: true, insertedId: result.insertedId });
      } catch (err) {
        res.status(500).json({ message: "Failed to submit booking" });
      }
    });

    // Get logged-in creator's bookings (/my-bookings)
    app.get("/api/bookings", verifyToken, async (req, res) => {
      try {
        const list = await bookingsCollection
          .find({ userEmail: req.user.email })
          .sort({ createdAt: -1 })
          .toArray();
        res.json(list);
      } catch (err) {
        res.status(500).json({ message: "Failed to fetch your bookings" });
      }
    });

    // Cancel a Pending booking
    app.patch("/api/bookings/:id/cancel", verifyToken, async (req, res) => {
      try {
        const { id } = req.params;
        if (!ObjectId.isValid(id)) {
          return res.status(400).json({ message: "Invalid booking ID" });
        }

        const booking = await bookingsCollection.findOne({ _id: new ObjectId(id) });
        if (!booking) {
          return res.status(404).json({ message: "Booking not found" });
        }
        if (booking.userEmail !== req.user.email) {
          return res.status(403).json({ message: "Unauthorized action" });
        }
        if (booking.status !== "Pending") {
          return res.status(400).json({ message: "Only Pending bookings can be cancelled." });
        }

        await bookingsCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: { status: "Cancelled", updatedAt: new Date() } }
        );
        res.json({ success: true, message: "Booking cancelled successfully" });
      } catch (err) {
        res.status(500).json({ message: "Failed to cancel booking" });
      }
    });
  } finally {
    // Keep connection open
  }
}

run().catch(console.dir);

app.listen(port, () => {
  console.log(`StudioSpace server listening on port ${port}`);
});