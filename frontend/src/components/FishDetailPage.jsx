import { useEffect, useState } from 'react';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import ContentReportButton from './ContentReportButton.jsx';

// These links cover the individual facts shown for the reviewed species below.
const factSourceSlugs = {
  betta: 'siamese-fighting-fish-bettas',
  guppy: 'guppies-and-mollies',
  molly: 'guppies-and-mollies',
  'zebra-danio': 'danios-and-white-cloud-mountain-minnows',
  'white-cloud-minnow': 'danios-and-white-cloud-mountain-minnows',
  neon: 'tetras-and-pencilfish',
  angelfish: 'american-cichlids',
};

function Fact({ label, value, source }) {
  return <div className="fish-fact">
    <dt>{label}</dt>
    <dd>{value}{source && <> · <a href={source} target="_blank" rel="noreferrer" aria-label={`OATA: ${label}`}>OATA ↗</a></>}</dd>
  </div>;
}

export default function FishDetailPage({ fish, onBack, onFindShops, user }) {
  const hasMotionMedia = Boolean(fish.video || fish.animatedImage);
  const [isAnimated, setIsAnimated] = useState(false);
  useEffect(() => setIsAnimated(false), [fish.id]);
  const slug = factSourceSlugs[fish.id];
  const careSource = slug && fish.sources?.find(({ url }) => url.includes(`how-to-look-after-${slug}`))?.url;

  return (
    <section className="fish-detail">
      <Button className="detail-back-inline" onClick={onBack}>← Quay lại danh mục cá</Button>

      <div className="detail-hero">
        <div className="detail-media">
          <img className="detail-poster" src={isAnimated && !fish.video && fish.animatedImage ? fish.animatedImage : fish.image} alt={fish.name} onError={(event) => { if (!event.currentTarget.src.endsWith('/images/fish-placeholder.svg')) event.currentTarget.src = '/images/fish-placeholder.svg'; }} />
          {fish.video && isAnimated && <video
            className="detail-video"
            autoPlay
            muted
            loop
            playsInline
            preload="metadata"
            poster={fish.image}
            aria-label={`Video ${fish.name} đang bơi`}
            onError={(event) => { event.currentTarget.style.display = 'none'; }}
          >
            <source src={fish.video} type={fish.videoType || 'video/mp4'} />
          </video>}
          {hasMotionMedia && <Button
            className="detail-media-toggle"
            size="small"
            aria-pressed={isAnimated}
            onClick={() => setIsAnimated((current) => !current)}
          >
            {isAnimated ? 'Ảnh động · Chuyển sang ảnh tĩnh' : 'Ảnh tĩnh · Chuyển sang ảnh động'}
          </Button>}
          {isAnimated && fish.video && (fish.videoSource
            ? <a className="detail-video-credit" href={fish.videoSource} target="_blank" rel="noreferrer">Video: {fish.videoCredit || 'Nguồn video'} ↗</a>
            : <span className="detail-video-credit">Video: {fish.videoCredit}</span>)}
          {isAnimated && !fish.video && fish.animatedImage && (fish.animatedImageSource
            ? <a className="detail-video-credit" href={fish.animatedImageSource} target="_blank" rel="noreferrer">Ảnh động: {fish.animatedImageCredit || 'Nguồn ảnh'} ↗</a>
            : <span className="detail-video-credit">Ảnh động: {fish.animatedImageCredit}</span>)}
          {(!isAnimated || !hasMotionMedia) && fish.imageCredit && (fish.imageSource
            ? <a className="detail-video-credit" href={fish.imageSource} target="_blank" rel="noreferrer">Ảnh: {fish.imageCredit} ↗</a>
            : <span className="detail-video-credit">Ảnh: {fish.imageCredit}</span>)}
        </div>
        <div className="detail-intro">
          <div className="eyebrow"><span /> {fish.category}</div>
          <h1>{fish.name}</h1>
          <p className="scientific-name">{fish.scientificName}</p>
          <p>{fish.description}</p>
          <Chip className={`difficulty ${fish.level}`} label={fish.difficulty} />
        </div>
      </div>

      <div className="detail-shop-action">
        <Button className="admin-secondary" onClick={() => onFindShops(fish)}>Tìm cửa hàng để hỏi mua {fish.name}</Button>
      </div>
      <div className="detail-content">
        <section className="detail-panel">
          <div className="eyebrow"><span /> ĐIỀU KIỆN CƠ BẢN</div>
          <h2>Môi trường sống</h2>
          <dl className="fish-facts">
            <Fact label="Kích thước bể" value={fish.tank} source={careSource} />
            <Fact label="Nhiệt độ tham khảo" value={fish.temperature} />
            <Fact label="pH tham khảo" value={fish.ph} />
            <Fact label="Kích thước / đặc điểm" value={fish.summary} />
          </dl>
        </section>

        <section className="detail-panel">
          <div className="eyebrow"><span /> CHĂM SÓC HẰNG NGÀY</div>
          <h2>Điều cá cần</h2>
          <dl className="fish-facts">
            <Fact label="Nuôi theo nhóm" value={fish.groupSize} source={careSource} />
            <Fact label="Thức ăn" value={fish.food} />
            <Fact label="Sống chung" value={fish.compatibility} />
          </dl>
        </section>
      </div>

      <aside className="detail-sources">
        <ContentReportButton user={user} targetType="fish" targetId={fish.id} targetLabel={fish.name} />
        <h2>Nguồn tham khảo</h2>
        <p className="data-review-note">{fish.dataStatus === 'reviewed' ? `Hồ sơ được đối chiếu nguồn lần gần nhất: ${fish.reviewedAt || 'chưa ghi ngày'}.` : 'Hồ sơ đang cần kiểm tra thêm nguồn và thông số.'} Thông số chăm sóc là hướng dẫn tham khảo; một số mốc có thể là hướng dẫn chung theo nhóm, không phải tối ưu riêng cho mọi dòng cá.</p>
        {fish.minTankLiters && <p className="data-review-note">Bể tối thiểu đang dùng để lọc danh mục: khoảng {fish.minTankLiters}L cho nhóm/cá theo hướng dẫn hồ sơ. Đây là mốc sàng lọc, không thay thế việc tính bể theo cá trưởng thành, kích thước bể và lọc.</p>}
        <ul>
          {(fish.sources || []).map((source) => (
            <li key={source.url}><a href={source.url} target="_blank" rel="noreferrer">{source.label} ↗</a></li>
          ))}
        </ul>
      </aside>
    </section>
  );
}
