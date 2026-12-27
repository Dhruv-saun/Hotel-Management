/**
 * DishMenuCard
 * Visual menu card shown in the Guest ordering grid.
 * Displays a lazy-loaded local dish photo (with category emoji fallback),
 * station pill overlay (tandoor / grill / general), dish title, description, price, and "+" add button.
 */
import React, { useState } from 'react';
import { t } from '../i18n/index.js';

export const CATEGORY_ICONS = {
  breads: '🫓',
  starters: '🍢',
  mains: '🍛',
  drinks: '🥤',
  desserts: '🍮',
};

export const DISH_PHOTO_URLS = {
  'Paneer Tikka': '/dishes/paneer-tikka.jpg',
  'Chicken Tandoori (Half)': '/dishes/chicken-tandoori.jpg',
  'Garlic Naan': '/dishes/garlic-naan.jpg',
  'Butter Roti': '/dishes/butter-roti.jpg',
  'Veg Seekh Kebab': '/dishes/veg-seekh-kebab.jpg',
  'Grilled Chicken Skewers': '/dishes/grilled-chicken-skewers.jpg',
  'Dal Makhani': '/dishes/dal-makhani.jpg',
  'Paneer Butter Masala': '/dishes/paneer-butter-masala.jpg',
  'Veg Biryani': '/dishes/veg-biryani.jpg',
  'Chicken Curry': '/dishes/chicken-curry.jpg',
  'Jeera Rice': '/dishes/jeera-rice.jpg',
  'Masala Chai': '/dishes/masala-chai.jpg',
  'Fresh Lime Soda': '/dishes/fresh-lime-soda.jpg',
  'Gulab Jamun': '/dishes/gulab-jamun.jpg',
};

export function DishMenuCard({ item, disabled, onSelectDish }) {
  const [imageFailed, setImageFailed] = useState(false);
  const imageSrc = item.image_url || DISH_PHOTO_URLS[item.name];

  return (
    <article className="menu-card">
      <div className={`menu-card-media dish-thumb-${item.category}`}>
        {imageSrc && !imageFailed ? (
          <img
            src={imageSrc}
            alt={item.name}
            loading="lazy"
            decoding="async"
            onError={() => setImageFailed(true)}
          />
        ) : (
          <span className="media-fallback-emoji" aria-hidden="true">
            {CATEGORY_ICONS[item.category] || '🍽️'}
          </span>
        )}
        <span className="menu-card-station">{item.station}</span>
      </div>

      <div className="menu-card-body">
        <h3>{item.name}</h3>
        <div className="menu-card-desc">{item.description}</div>
        <div className="menu-card-footer">
          <span className="price">
            {t('currency')}{Number(item.price).toFixed(2)}
          </span>
          <button
            type="button"
            className="btn btn-primary dish-add-btn"
            aria-label={t('guestFlow.addToCart')}
            disabled={disabled}
            onClick={() => onSelectDish(item)}
          >
            +
          </button>
        </div>
      </div>
    </article>
  );
}
