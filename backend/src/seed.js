import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { pool, withTx } from './db.js';
import { applySchema } from './initDb.js';
import { hashPin } from './auth.js';

/**
 * Idempotent seed for the Dehradun pilot scale:
 * - 14 tables (T1..T14)
 * - 2 chefs: 1 Tandoor Chef (stations: tandoor + general, per Rule 7.3), 1 Normal Chef (general)
 * - 6 waiters
 * - 4 kitchen helpers
 * - 1 admin
 * - Stations: general, tandoor, grill
 * - Sample menu items (placeholder data)
 */
export async function seedDatabase(targetPool = pool, options = {}) {
  const pin = options.pin ?? config.devSeedPin;
  if (!pin) {
    throw new Error(
      'Refusing to seed with a default PIN in production. Provide explicit PINs or set NODE_ENV=development.'
    );
  }
  const publicUrl = options.publicUrl ?? config.publicUrl;
  const pinHash = await hashPin(pin);

  await applySchema(targetPool);

  await withTx(async (client) => {
    // 1. Stations
    const stations = [
      ['general', 'General Kitchen'],
      ['tandoor', 'Tandoor'],
      ['grill', 'Grill'],
    ];
    for (const [name, label] of stations) {
      await client.query(
        `INSERT INTO stations (name, label) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING`,
        [name, label]
      );
    }

    // 2. 14 Tables (T1..T14)
    for (let i = 1; i <= 14; i += 1) {
      const label = `T${i}`;
      const qrLink = `${publicUrl.replace(/\/$/, '')}/t/${label}`;
      await client.query(
        `INSERT INTO restaurant_tables (label, qr_link, status)
         VALUES ($1, $2, 'free')
         ON CONFLICT (label) DO UPDATE SET qr_link = EXCLUDED.qr_link`,
        [label, qrLink]
      );
    }

    // 3. Staff (2 chefs, 6 waiters, 4 helpers, 1 admin)
    const staffSeed = [
      ['Chef Vikram (Tandoor)', 'chef'],
      ['Chef Asha (General)', 'chef'],
      ['Waiter Arjun', 'waiter'],
      ['Waiter Meera', 'waiter'],
      ['Waiter Rohan', 'waiter'],
      ['Waiter Priya', 'waiter'],
      ['Waiter Kabir', 'waiter'],
      ['Waiter Nisha', 'waiter'],
      ['Helper Deepak', 'helper'],
      ['Helper Sunita', 'helper'],
      ['Helper Manoj', 'helper'],
      ['Helper Rekha', 'helper'],
      ['Admin', 'admin'],
    ];

    const staffIds = new Map();
    for (const [name, role] of staffSeed) {
      const res = await client.query(
        `INSERT INTO staff (name, role, on_duty, pin_hash)
         VALUES ($1, $2, TRUE, $3)
         ON CONFLICT (name) DO UPDATE SET role = EXCLUDED.role
         RETURNING id`,
        [name, role, pinHash]
      );
      staffIds.set(name, res.rows[0].id);
    }

    // 4. Station assignments (Rule 7.3: Tandoor chef covers BOTH tandoor and general)
    const tandoorChefId = staffIds.get('Chef Vikram (Tandoor)');
    const normalChefId = staffIds.get('Chef Asha (General)');

    const assignments = [
      [tandoorChefId, 'tandoor'],
      [tandoorChefId, 'general'],
      [tandoorChefId, 'grill'],
      [normalChefId, 'general'],
    ];
    for (const [chefId, station] of assignments) {
      await client.query(
        `INSERT INTO station_assignments (chef_id, station)
         VALUES ($1, $2)
         ON CONFLICT (chef_id, station) DO NOTHING`,
        [chefId, station]
      );
    }

    // 5. Sample Menu (placeholder names/prices)
    const menuSeed = [
      ['Paneer Tikka', 'Char-grilled cottage cheese marinated in spiced yoghurt.', '260.00', 'starters', 'tandoor', 20],
      ['Chicken Tandoori (Half)', 'Smoky clay-oven roasted chicken with mint chutney.', '340.00', 'starters', 'tandoor', 15],
      ['Garlic Naan', 'Soft tandoori flatbread brushed with garlic butter.', '65.00', 'breads', 'tandoor', 40],
      ['Butter Roti', 'Whole-wheat roti from the tandoor.', '35.00', 'breads', 'tandoor', 50],
      ['Veg Seekh Kebab', 'Spiced vegetable skewers grilled to order.', '220.00', 'starters', 'grill', 18],
      ['Grilled Chicken Skewers', 'Herb-marinated chicken grilled over flame.', '320.00', 'starters', 'grill', 16],
      ['Dal Makhani', 'Slow-simmered black lentils with butter and cream.', '240.00', 'mains', 'general', 25],
      ['Paneer Butter Masala', 'Cottage cheese simmered in rich tomato gravy.', '280.00', 'mains', 'general', 20],
      ['Veg Biryani', 'Aromatic basmati rice cooked with vegetables and spices.', '250.00', 'mains', 'general', 18],
      ['Chicken Curry', 'Homestyle Dehradun chicken curry.', '310.00', 'mains', 'general', 15],
      ['Jeera Rice', 'Steamed basmati rice tempered with cumin.', '150.00', 'mains', 'general', 30],
      ['Masala Chai', 'Spiced Indian milk tea.', '50.00', 'drinks', 'general', 40],
      ['Fresh Lime Soda', 'Sweet or salted lime soda.', '70.00', 'drinks', 'general', 35],
      ['Gulab Jamun', 'Warm milk dumplings in saffron sugar syrup.', '120.00', 'desserts', 'general', 24],
    ];

    for (const [name, description, price, category, station, stock] of menuSeed) {
      await client.query(
        `INSERT INTO menu_items (name, description, price, category, station, stock_quantity, blocked)
         VALUES ($1, $2, $3, $4, $5, $6, FALSE)
         ON CONFLICT (name) DO NOTHING`,
        [name, description, price, category, station, stock]
      );
    }
  }, targetPool);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  seedDatabase()
    .then(() => {
      console.log('Database seeded successfully.');
      return pool.end();
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
