import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import Favorite from '@mui/icons-material/Favorite';
import FavoriteBorder from '@mui/icons-material/FavoriteBorder';
import { useState } from 'react';
import { sharedRange } from '../utils/catalog.js';

const INITIAL_FISH_COUNT = 6;

function FishCard({ fish, saved, onSelectFish, onToggleFavorite, canSave, favoriteDisabled, comparing, onToggleCompare, style }) {
  const [imageSource, setImageSource] = useState(fish.image);

  return (
    <Card className="fish-card" elevation={0} style={style}>
      <div className="fish-image">
        <img className="fish-card-photo" src={imageSource} alt={fish.name} loading="lazy" onError={() => setImageSource('/images/fish-placeholder.svg')} />
        <span className="card-tag">{fish.category}</span>
        {canSave !== 'hidden' && <IconButton className={`heart ${saved ? 'saved' : ''}`} aria-label={saved ? `Bỏ lưu ${fish.name}` : canSave ? `Lưu ${fish.name}` : `Đăng nhập để lưu ${fish.name}`} aria-pressed={saved} disabled={favoriteDisabled} onClick={() => onToggleFavorite(fish.id)}>
          {saved ? <Favorite /> : <FavoriteBorder />}
        </IconButton>}
      </div>
      <div className="fish-info">
        <div>
          <button id={`fish-card-${fish.id}`} className="fish-name" type="button" onClick={() => onSelectFish(fish)}>{fish.name}</button>
          <p><em>{fish.scientificName}</em> · {fish.description}</p>
        </div>
        <Chip className={`difficulty ${fish.level}`} label={fish.difficulty} size="small" />
      </div>
      <div className="fish-meta">
        <span>✧ {fish.summary}</span>
        <Button className="fish-open" onClick={() => onSelectFish(fish)}>Xem hồ sơ ↗</Button>
        <Button className={`compare-button ${comparing ? 'selected' : ''}`} onClick={() => onToggleCompare(fish.id)} aria-pressed={comparing}>
          {comparing ? 'Đã chọn so sánh' : '＋ So sánh'}
        </Button>
      </div>
    </Card>
  );
}

export default function SpeciesSection({ fish, allFish, onSelectFish, user, favorites, onToggleFavorite, showFavorites, onToggleFavoriteView, compareIds, onToggleCompare, onClearCompare,
  showAllFish, onToggleShowAll, onClearFilters, suggestions, onSuggestion, sessionLoading, pendingFavorites, favoriteNotice }) {
  const [compareNotice, setCompareNotice] = useState('');

  function toggleComparison(id) {
    if (compareIds.length === 3 && !compareIds.includes(id)) {
      setCompareNotice('Đã đủ 3 loài. Bỏ một loài để thêm loài khác.');
      return;
    }
    setCompareNotice('');
    onToggleCompare(id);
  }
  const comparedFish = allFish.filter((item) => compareIds.includes(item.id));
  const visibleFish = showAllFish ? fish : fish.slice(0, INITIAL_FISH_COUNT);
  const compareRows = [
    ['Kích thước bể tham khảo', 'tank'], ['Nhiệt độ', 'temperature'], ['pH', 'ph'],
    ['Độ khó', 'difficulty'], ['Tính cách', 'temperamentLabel'], ['Nuôi theo nhóm', 'groupSize'], ['Sống chung', 'compatibility'],
  ];
  const temperamentLabels = { peaceful: 'Hiền', active: 'Bơi khỏe', independent: 'Độc lập', 'semi-aggressive': 'Cần chọn bạn bể kỹ' };

  return (
    <section className="section species-section" id="species">
      <div className="section-heading">
        <div><div className="eyebrow"><span /> KHÁM PHÁ CÁ NƯỚC NGỌT</div><h2>Mỗi loài cá, một<br /><em>cá tính riêng.</em></h2></div>
        <div className="species-actions">
          <p>Từ những người bạn dễ gần cho người mới đến các sắc màu đầy mê hoặc cho bể cá của bạn.</p>
          {user?.role === 'customer' && <Button className={`favorite-filter ${showFavorites ? 'active' : ''}`} onClick={onToggleFavoriteView}>{showFavorites ? 'Xem tất cả cá' : `Cá yêu thích (${favorites.length})`}</Button>}
        </div>
      </div>

      {favoriteNotice && <p className="workspace-notice" role="status">{favoriteNotice}</p>}

      {comparedFish.length > 0 && <aside className="comparison-toolbar" aria-label="Loài đang so sánh">
        <strong>Đã chọn {comparedFish.length}/3</strong>
        {comparedFish.map((item) => (
          <button type="button" className="admin-secondary" key={item.id} onClick={() => toggleComparison(item.id)} aria-label={`Bỏ ${item.name} khỏi so sánh`}>
            {item.name} ×
          </button>
        ))}
        <Button href="#fish-comparison">Xem so sánh</Button>
        <span role="status">{compareNotice}</span>
      </aside>}

      <div className="species-grid">
        {fish.length ? visibleFish.map((item, index) => (
          <FishCard
            fish={item}
            key={item.id}
            style={{ '--card-index': Math.min(index, 8) }}
            saved={favorites.includes(item.id)}
            favoriteDisabled={sessionLoading || pendingFavorites.includes(item.id)}
            canSave={user?.role === 'admin' ? 'hidden' : user?.role === 'customer'}
            comparing={compareIds.includes(item.id)}
            onToggleCompare={toggleComparison}
            onSelectFish={onSelectFish}
            onToggleFavorite={onToggleFavorite}
          />
        )) : <div className="empty-state">
          <p role="status">{showFavorites ? 'Không có cá yêu thích khớp bộ lọc.' : 'Chưa tìm thấy loài cá phù hợp.'}</p>
          {suggestions.map((item) => <Button key={item.id} onClick={() => onSuggestion(item.name)}>{item.name}</Button>)}
          <Button onClick={onClearFilters}>Xóa bộ lọc</Button>
        </div>}
      </div>

      {fish.length > INITIAL_FISH_COUNT && (
        <div className="list-expand-actions">
          <Button
            className="list-expand-button"
            onClick={onToggleShowAll}
            aria-expanded={showAllFish}
          >
            {showAllFish ? 'Thu gọn danh sách' : `Xem thêm ${fish.length - INITIAL_FISH_COUNT} loài cá`}
            <span aria-hidden="true">{showAllFish ? '↑' : '↓'}</span>
          </Button>
        </div>
      )}

      <section className="compare-area" id="fish-comparison" aria-label="So sánh loài cá">
        <div className="compare-heading">
          <div><strong>So sánh loài cá</strong><small>Chọn tối đa 3 loài để đối chiếu thông số.</small></div>
          {compareIds.length > 0 && <Button onClick={() => { setCompareNotice(''); onClearCompare(); }}>Bỏ chọn tất cả</Button>}
        </div>
        {comparedFish.length >= 2 ? <>
          <p className="compare-hint">
            Nhiệt độ giao nhau: {formatOverlap(comparedFish, 'temperature', ' °C')} ·
            pH giao nhau: {formatOverlap(comparedFish, 'ph')}
          </p>
          <p className="compare-hint">Đọc thêm tính cách, số lượng nuôi theo đàn và kích thước trưởng thành trước khi ghép cá.</p>
          <div className="compare-table-wrap" tabIndex={0} role="region" aria-label="Bảng so sánh, có thể cuộn ngang">
            <table className="compare-table">
              <thead><tr>
                <th scope="col">Tiêu chí</th>
                {comparedFish.map((item) => <th scope="col" key={item.id}>{item.name}<em>{item.scientificName}</em></th>)}
              </tr></thead>
              <tbody>{compareRows.map(([label, field]) => (
                <tr key={field}>
                  <th scope="row">{label}</th>
                  {comparedFish.map((item) => (
                    <td key={item.id}>{(field === 'temperamentLabel' ? temperamentLabels[item.temperament] : item[field]) || 'Chưa cập nhật'}</td>
                  ))}
                </tr>
              ))}</tbody>
            </table>
          </div>
        </> : <p className="compare-hint">Chọn ít nhất hai loài trong danh mục để xem bảng.</p>}
      </section>
    </section>
  );
}

function formatOverlap(fish, field, unit = '') {
  const range = sharedRange(fish, field);
  if (!range) return 'chưa đủ dữ liệu';
  const [min, max] = range;
  if (min > max) return 'không có khoảng chung';
  return min === max ? `${min}${unit}` : `${min}–${max}${unit}`;
}
