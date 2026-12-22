import { hashPin } from './auth.js';
import { config } from './config.js';

const MENU = [
  ['Paneer Tikka', 'Tandoor-grilled cottage cheese', 280, 'starters', 'tandoor'],
  ['Tandoori Chicken', 'Half chicken, clay oven', 420, 'mains', 'tandoor'],
  ['Butter Naan', 'Tandoor bread', 60, 'breads', 'tandoor'],
  ['Garlic Naan', 'Tandoor bread with garlic', 70, 'breads', 'tandoor'],
  ['Dal Makhani', 'Slow-cooked black lentils', 260, 'mains', 'general'],
  ['Paneer Butter Masala', 'Creamy tomato gravy', 320, 'mains', 'general'],
  ['Veg Biryani', 'Aromatic rice with vegetables', 240, 'mains', 'general'],
  ['Chicken Curry', 'House gravy', 340, 'mains', 'general'],
  ['Veg Spring Roll', 'Crisp rolls, 6 pcs', 180, 'starters', 'general'],
  ['Gulab Jamun', '2 pieces', 90, 'desserts', 'general'],
  ['Masala Chai', 'Hot tea', 40, 'drinks', 'general'],
  ['Fresh Lime Soda', 'Sweet or salted', 70, 'drinks', 'general'],
];

// Dev-only PINs, printed in the README. Real deployments must change them.
export const DEV_PIN = '1234';

/** Seeds the design-scale roster. Skips if staff already exist. Returns true if it seeded. */
export async function seed(pool) {
  const { rows } = await pool.query('SELECT 1 FROM staff LIMIT 1');
  if (rows.length) return false;
  const pin = hashPin(DEV_PIN);
  const add = async (name, role) =>
    (await pool.query('INSERT INTO staff(name,role,pin_hash) VALUES ($1,$2,$3) RETURNING id', [name, role, pin])).rows[0].id;

  await add('Admin', 'admin');
  for (let i = 1; i <= 6; i++) await add(`Waiter ${i}`, 'waiter');
  const normal = await add('Chef Ravi (normal)', 'chef');
  const tandoor = await add('Chef Imran (tandoor)', 'chef');
  await pool.query('INSERT INTO station_assignments(chef_id,station) VALUES ($1,$2),($3,$4)', [normal, 'general', tandoor, 'tandoor']);

  for (let i = 1; i <= 14; i++) {
    await pool.query('INSERT INTO restaurant_tables(label,qr_link) VALUES ($1,$2)', [`T${i}`, `${config.publicUrl}/t/T${i}`]);
  }
  for (const [name, description, price, category, station] of MENU) {
    await pool.query('INSERT INTO menu_items(name,description,price,category,station) VALUES ($1,$2,$3,$4,$5)',
      [name, description, price, category, station]);
  }
  return true;
}
