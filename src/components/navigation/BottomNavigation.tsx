import { NavLink } from 'react-router-dom';
import { NAVIGATION_ITEMS } from '../../app/navigation';

export function BottomNavigation() {
  const visibleItems = [...NAVIGATION_ITEMS]
    .filter((item) => item.visible)
    .sort((first, second) => first.order - second.order);

  return (
    <nav className="bottom-navigation" aria-label="Main navigation">
      {visibleItems.map((item) => {
        const Icon = item.icon;

        return (
          <NavLink
            key={item.id}
            to={item.to}
            end={item.id === 'home'}
            className={({ isActive }) =>
              'bottom-navigation__item' + (isActive ? ' is-active' : '')
            }
          >
            <Icon size={19} strokeWidth={1.7} aria-hidden="true" />
            <span>{item.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );
}
