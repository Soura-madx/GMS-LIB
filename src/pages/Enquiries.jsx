import EnquiriesDrawer from '../components/EnquiriesDrawer.jsx';
export default function Enquiries() {
  return <EnquiriesDrawer onClose={() => window.history.back()} />;
}
