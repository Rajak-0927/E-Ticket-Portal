const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Event = require('../models/Event');
require('dotenv').config();

const futureDate = (daysAhead, hours = 19, minutes = 30) => {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  d.setHours(hours, minutes, 0, 0);
  return d;
};

// Sample recent movies and events data (2025-2027)
const sampleEvents = [
  // Recent Hollywood & Pan-India Blockbusters
  {
    title: "Avengers: Doomsday",
    description: "Marvel's monumental crossover event brings Earth's Mightiest Heroes, the Fantastic Four, and the X-Men face to face against Victor von Doom in a multiverse-shattering theatrical spectacle.",
    category: "Movie",
    releaseDate: new Date('2026-12-18'),
    dateTime: futureDate(2, 19, 30),
    venue: {
      name: "PVR IMAX",
      address: "Phoenix MarketCity Mall, Whitefield",
      city: "Bangalore"
    },
    image: "/posters/doomsday.jpg"
  },
  {
    title: "Avatar: Fire and Ash",
    description: "Jake Sully and Neytiri journey across uncharted volcanic regions of Pandora and encounter the fierce Ash People as the conflict for Pandora's future intensifies.",
    category: "Movie",
    releaseDate: new Date('2025-12-19'),
    dateTime: futureDate(3, 18, 0),
    venue: {
      name: "INOX IMAX 3D",
      address: "Forum Mall, Koramangala",
      city: "Bangalore"
    },
    image: "/posters/avatar3.jpg"
  },
  {
    title: "They Call Him OG",
    description: "After vanishing from the Mumbai underworld for a decade, ruthless gangster Ojas Gambheera returns to reclaim his empire in an adrenaline-charged Telugu action drama.",
    category: "Movie",
    releaseDate: new Date('2025-09-25'),
    dateTime: futureDate(2, 20, 30),
    venue: {
      name: "Sudarshan 35MM",
      address: "Brodipet Main Road",
      city: "Guntur"
    },
    image: "/posters/og.jpg"
  },
  {
    title: "Pushpa 2: The Rule",
    description: "Pushpa Raj expands his red sandalwood syndicate across international borders while locking horns with SP Bhanwar Singh Shekhawat in a high-stakes showdown.",
    category: "Movie",
    releaseDate: new Date('2024-12-05'),
    dateTime: futureDate(3, 21, 0),
    venue: {
      name: "Cinepolis Guntur",
      address: "Vijaya Krishna Mall, Lakshmipuram",
      city: "Guntur"
    },
    image: "/posters/pushpa2.jpg"
  },
  {
    title: "Kalki 2898 AD",
    description: "Set in the dystopian city of Kashi in 2898 AD, an ancient prophecy intertwines the fate of a bounty hunter Bhairava with the mythical protector of the future.",
    category: "Movie",
    releaseDate: new Date('2024-06-27'),
    dateTime: futureDate(4, 19, 0),
    venue: {
      name: "AMB Cinemas",
      address: "Gachibowli Main Road",
      city: "Hyderabad"
    },
    image: "/posters/kalki.jpg"
  },
  {
    title: "Coolie",
    description: "A gripping Tamil-Telugu action thriller following a former gold-smuggling dockyard leader who confronts a ruthless syndicate threatening his past.",
    category: "Movie",
    releaseDate: new Date('2025-08-14'),
    dateTime: futureDate(5, 17, 30),
    venue: {
      name: "Sathyam Cinemas",
      address: "Royapettah High Road",
      city: "Chennai"
    },
    image: "/posters/coolie.jpg"
  },
  {
    title: "Devara: Part 1",
    description: "Along a treacherous coastal belt, a fearless chieftain enforces peace until betrayal turns the seas red and forces his heir to rise against fear itself.",
    category: "Movie",
    releaseDate: new Date('2024-09-27'),
    dateTime: futureDate(5, 20, 0),
    venue: {
      name: "Mythri Multiplex",
      address: "Arundelpet Main Road",
      city: "Guntur"
    },
    image: "/posters/devara.jpg"
  },
  {
    title: "F1: The Movie",
    description: "A veteran Formula One driver comes out of retirement to mentor a rising rookie and lead an underdog racing team across the world's fastest circuits.",
    category: "Movie",
    releaseDate: new Date('2025-06-27'),
    dateTime: futureDate(6, 16, 30),
    venue: {
      name: "PVR Director's Cut",
      address: "Orion Mall, Rajajinagar",
      city: "Bangalore"
    },
    image: "/posters/f1.png"
  },
  {
    title: "Superman",
    description: "Clark Kent reconciles his Kryptonian heritage with his human upbringing in Smallville as he steps forward as a beacon of hope in a cynical world.",
    category: "Movie",
    releaseDate: new Date('2025-07-11'),
    dateTime: futureDate(6, 20, 15),
    venue: {
      name: "IMAX Theatre",
      address: "Mantri Square Mall, Malleshwaram",
      city: "Bangalore"
    },
    image: "/posters/superman25.jpg"
  },
  {
    title: "Mission: Impossible - The Final Reckoning",
    description: "Ethan Hunt and the IMF team race against time to stop a rogue artificial intelligence from triggering global catastrophe.",
    category: "Movie",
    releaseDate: new Date('2025-05-23'),
    dateTime: futureDate(7, 19, 30),
    venue: {
      name: "INOX Laserplex",
      address: "Inorbit Mall, Malad West",
      city: "Mumbai"
    },
    image: "/posters/mi8.jpg"
  },

  // Concerts
  {
    title: "AR Rahman Live in Concert",
    description: "Experience the magic of Oscar-winning composer AR Rahman live in concert. An evening filled with his greatest hits performed with a full symphony orchestra.",
    category: "Concert",
    dateTime: futureDate(8, 19, 0),
    venue: {
      name: "Palace Grounds",
      address: "Jayamahal Road, Near Cantonment Railway Station",
      city: "Bangalore"
    },
    image: "/posters/rahman.jpg"
  },
  {
    title: "Coldplay: Music of the Spheres Tour",
    description: "British rock band Coldplay brings their spectacular stadium world tour to India featuring hits including Yellow, Fix You, Viva La Vida, and Moon Music.",
    category: "Concert",
    dateTime: futureDate(10, 20, 0),
    venue: {
      name: "DY Patil Stadium",
      address: "Nerul, Navi Mumbai",
      city: "Mumbai"
    },
    image: "/posters/coldplay.jpg"
  },
  {
    title: "Arijit Singh Live",
    description: "The voice of Indian cinema, Arijit Singh, performs his most beloved chartbusters live in an unforgettable arena concert.",
    category: "Concert",
    dateTime: futureDate(12, 18, 30),
    venue: {
      name: "Gachibowli Stadium",
      address: "Financial District",
      city: "Hyderabad"
    },
    image: "/posters/arijit.jpg"
  },

  // Sports
  {
    title: "IPL T20 Showdown: RCB vs CSK",
    description: "India's biggest cricket rivalry returns! Royal Challengers Bengaluru takes on Chennai Super Kings in a high-voltage night clash at Chinnaswamy.",
    category: "Sports",
    dateTime: futureDate(9, 19, 30),
    venue: {
      name: "M. Chinnaswamy Stadium",
      address: "Cubbon Park, Queens Road",
      city: "Bangalore"
    },
    image: "/posters/ipl2026.jpg"
  },
  {
    title: "ISL Clash: Bengaluru FC vs Mumbai City FC",
    description: "Indian Super League action at its finest! Bengaluru FC hosts Mumbai City FC under the floodlights at Kanteerava.",
    category: "Sports",
    dateTime: futureDate(11, 17, 0),
    venue: {
      name: "Sree Kanteerava Stadium",
      address: "Nrupathunga Road, Sampangi Rama Nagar",
      city: "Bangalore"
    },
    image: "/posters/football.png"
  },

  // Theater
  {
    title: "Hamlet - The Classic",
    description: "Shakespeare's timeless tragedy comes alive on stage with acclaimed theatre artists and modern lighting design.",
    category: "Theater",
    dateTime: futureDate(13, 19, 30),
    venue: {
      name: "Ranga Shankara Theatre",
      address: "36/2, 8th Cross, 4th Block, Jayanagar",
      city: "Bangalore"
    },
    image: "/posters/hamlet.jpg"
  },
  {
    title: "The Lion King Musical",
    description: "Disney's award-winning musical brings the Pride Lands to life with spectacular costumes, puppetry, and live orchestra.",
    category: "Theater",
    dateTime: futureDate(14, 18, 0),
    venue: {
      name: "NMACC Grand Theatre",
      address: "Bandra Kurla Complex",
      city: "Mumbai"
    },
    image: "/posters/lionking.jpg"
  },

  // Comedy
  {
    title: "Zakir Khan Live - Papa Yaar",
    description: "India's favorite storyteller Zakir Khan brings his brand-new stand-up comedy tour filled with witty stories and relatable humor.",
    category: "Comedy",
    dateTime: futureDate(7, 20, 0),
    venue: {
      name: "Shilpakala Vedika",
      address: "HITEC City, Madhapur",
      city: "Hyderabad"
    },
    image: "/posters/zakir.jpg"
  },
  {
    title: "Kenny Sebastian Live",
    description: "Musician-comedian Kenny Sebastian presents his new stand-up comedy special filled with musical sketches and sharp observations.",
    category: "Comedy",
    dateTime: futureDate(15, 19, 0),
    venue: {
      name: "Good Shepherd Auditorium",
      address: "Museum Road, Shanthala Nagar",
      city: "Bangalore"
    },
    image: "/posters/kenny.jpg"
  }
];

// Generate seat layout for each event
function generateSeatLayout(eventType = 'default') {
  const seats = [];
  let rows, seatsPerRow;
  
  // Different layouts for different event types
  switch (eventType) {
    case 'Movie':
      rows = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
      seatsPerRow = 12;
      break;
    case 'Concert':
    case 'Sports':
      rows = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O'];
      seatsPerRow = 20;
      break;
    case 'Theater':
      rows = ['A', 'B', 'C', 'D', 'E', 'F'];
      seatsPerRow = 8;
      break;
    case 'Comedy':
      rows = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
      seatsPerRow = 10;
      break;
    default:
      rows = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
      seatsPerRow = 10;
  }
  
  rows.forEach((row, rowIndex) => {
    for (let seatNum = 1; seatNum <= seatsPerRow; seatNum++) {
      let category, price;
      
      // Pricing based on row position
      if (rowIndex < Math.ceil(rows.length * 0.3)) {
        category = 'Platinum';
        price = eventType === 'Movie' ? 350 : eventType === 'Concert' ? 2500 : eventType === 'Sports' ? 1500 : 800;
      } else if (rowIndex < Math.ceil(rows.length * 0.7)) {
        category = 'Gold';
        price = eventType === 'Movie' ? 250 : eventType === 'Concert' ? 1500 : eventType === 'Sports' ? 1000 : 500;
      } else {
        category = 'Silver';
        price = eventType === 'Movie' ? 150 : eventType === 'Concert' ? 800 : eventType === 'Sports' ? 600 : 300;
      }
      
      seats.push({
        row,
        number: seatNum,
        category,
        price,
        status: 'available'
      });
    }
  });
  
  return seats;
}

// Create admin user
const createAdminUser = async () => {
  try {
    const adminExists = await User.findOne({ email: 'admin@eticket.com' });
    if (adminExists) {
      console.log('Admin user already exists');
      return adminExists;
    }

    const admin = await User.create({
      name: 'Admin User',
      email: 'admin@eticket.com',
      mobile: '9999999999',
      password: 'Admin123',
      role: 'admin'
    });

    console.log('Admin user created successfully');
    return admin;
  } catch (error) {
    console.error('Error creating admin user:', error);
    throw error;
  }
};

// Seed events
const seedEvents = async (adminId) => {
  try {
    // Clear existing events
    await Event.deleteMany({});
    console.log('Cleared existing events');

    // Add seats to each event and set admin as creator
    const eventsWithSeats = sampleEvents.map(event => ({
      ...event,
      seats: generateSeatLayout(event.category),
      createdBy: adminId
    }));

    // Calculate total and available seats
    eventsWithSeats.forEach(event => {
      event.totalSeats = event.seats.length;
      event.availableSeats = event.seats.filter(seat => seat.status === 'available').length;
    });

    const createdEvents = await Event.insertMany(eventsWithSeats);
    console.log(`${createdEvents.length} events created successfully`);
    
    return createdEvents;
  } catch (error) {
    console.error('Error seeding events:', error);
    throw error;
  }
};

// Main seed function
const seedDatabase = async () => {
  try {
    // Connect to MongoDB
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/eticket-booking');
    console.log('Connected to MongoDB');

    // Create admin user
    const admin = await createAdminUser();

    // Seed events
    await seedEvents(admin._id);

    console.log('Database seeded successfully!');
    console.log('\n=== LOGIN CREDENTIALS ===');
    console.log('Admin Email: admin@eticket.com');
    console.log('Admin Password: Admin123');
    console.log('========================\n');

    process.exit(0);
  } catch (error) {
    console.error('Error seeding database:', error);
    process.exit(1);
  }
};

// Auto-seed once on fresh cloud database when events collection is empty
const seedIfEmpty = async () => {
  const admin = await createAdminUser();
  const count = await Event.countDocuments();
  if (count === 0) {
    console.log('Empty database detected — seeding initial events...');
    await seedEvents(admin._id);
  }
};

// Run if called directly
if (require.main === module) {
  seedDatabase();
}

module.exports = { seedDatabase, seedIfEmpty, sampleEvents, generateSeatLayout };