/* Offline India Cartographic Dataset — States & UTs, Rivers, Highways, Metro Arterials & Cities
 * Coordinates are WGS84 [lat, lon] pairs for exact Web Mercator projection.
 * Dynamically enriched at runtime with Districts (convex hulls) & Cities from Outlet Master CSV.
 */
window.INDIA_MAP_DATA = (function () {
  const BOUNDS = { minLat: 6.4, maxLat: 37.3, minLon: 67.8, maxLon: 97.6 };

  // Higher-precision WGS84 [lat, lon] polygons for all Indian States & Union Territories
  const STATES = [
    {
      code: 'JK', name: 'Jammu and Kashmir', zone: 'North', capital: 'Srinagar', label: [33.85, 74.85], fill: '#f5efe0',
      poly: [[32.28,75.05],[32.55,74.65],[32.85,74.38],[33.25,74.12],[33.75,73.92],[34.18,73.76],[34.62,73.88],[35.05,74.18],[35.65,74.65],[35.42,75.45],[34.72,75.85],[34.15,76.12],[33.48,76.35],[32.95,76.38],[32.55,75.92],[32.28,75.05]]
    },
    {
      code: 'LA', name: 'Ladakh', zone: 'North', capital: 'Leh', label: [34.45, 77.55], fill: '#f0ead9',
      poly: [[35.65,74.65],[36.45,74.95],[37.05,75.65],[36.65,76.65],[35.85,77.65],[35.35,78.85],[34.55,79.15],[33.65,78.85],[32.72,78.55],[32.88,77.35],[32.95,76.38],[33.48,76.35],[34.15,76.12],[34.72,75.85],[35.42,75.45],[35.65,74.65]]
    },
    {
      code: 'HP', name: 'Himachal Pradesh', zone: 'North', capital: 'Shimla', label: [31.95, 77.22], fill: '#f8f3e6',
      poly: [[32.55,75.92],[32.95,76.38],[32.88,77.35],[32.72,78.55],[31.95,79.02],[31.22,78.65],[30.52,77.62],[30.78,76.85],[31.25,76.35],[31.82,75.85],[32.28,75.55],[32.55,75.92]]
    },
    {
      code: 'PB', name: 'Punjab', zone: 'North', capital: 'Chandigarh', label: [31.02, 75.38], fill: '#f2ead7',
      poly: [[32.28,75.05],[32.28,75.55],[31.82,75.85],[31.25,76.35],[30.78,76.85],[30.18,76.62],[29.82,75.85],[29.62,74.75],[29.95,73.92],[30.58,74.18],[31.18,74.48],[31.85,74.65],[32.28,75.05]]
    },
    {
      code: 'CH', name: 'Chandigarh', zone: 'North', capital: 'Chandigarh', label: [30.74, 76.78], fill: '#e8dec5',
      poly: [[30.80,76.70],[30.80,76.86],[30.67,76.86],[30.67,76.70],[30.80,76.70]]
    },
    {
      code: 'UK', name: 'Uttarakhand', zone: 'North', capital: 'Dehradun', label: [30.12, 79.18], fill: '#f4eddc',
      poly: [[31.22,78.65],[31.38,79.12],[30.85,80.08],[30.22,81.02],[29.52,80.42],[28.95,80.05],[28.82,79.38],[29.28,78.65],[29.88,77.82],[30.52,77.62],[31.22,78.65]]
    },
    {
      code: 'HR', name: 'Haryana', zone: 'North', capital: 'Chandigarh', label: [29.22, 76.12], fill: '#f8f2e2',
      poly: [[30.78,76.85],[30.52,77.62],[29.88,77.82],[29.22,77.22],[28.85,77.20],[28.42,77.38],[27.85,77.22],[27.95,76.35],[28.35,75.75],[28.95,75.15],[29.52,74.65],[29.82,75.85],[30.18,76.62],[30.78,76.85]]
    },
    {
      code: 'DL', name: 'Delhi', zone: 'North', capital: 'New Delhi', label: [28.64, 77.18], fill: '#fbead6',
      poly: [[28.88,77.08],[28.86,77.21],[28.74,77.31],[28.64,77.34],[28.52,77.34],[28.42,77.22],[28.44,77.06],[28.50,76.94],[28.64,76.85],[28.78,76.92],[28.88,77.08]]
    },
    {
      code: 'RJ', name: 'Rajasthan', zone: 'North', capital: 'Jaipur', label: [26.68, 73.78], fill: '#f9f1dd',
      poly: [[29.95,73.92],[29.62,74.75],[29.52,74.65],[28.95,75.15],[28.35,75.75],[27.95,76.35],[27.85,77.22],[27.22,77.88],[26.68,78.12],[25.88,77.15],[25.25,76.85],[24.65,76.78],[24.18,75.88],[23.52,74.85],[23.18,74.38],[23.55,73.68],[24.38,72.52],[24.68,71.12],[25.55,70.22],[26.85,69.52],[27.68,70.25],[28.55,71.58],[29.42,72.85],[29.95,73.92]]
    },
    {
      code: 'UP', name: 'Uttar Pradesh', zone: 'East', capital: 'Lucknow', label: [26.95, 80.72], fill: '#f3eddd',
      poly: [[29.88,77.82],[29.28,78.65],[28.82,79.38],[28.95,80.05],[28.32,81.15],[27.62,82.58],[27.42,83.88],[26.68,84.42],[25.72,84.62],[25.12,83.62],[24.22,83.42],[23.98,82.72],[24.78,82.22],[25.12,80.88],[24.72,79.42],[25.28,78.42],[26.02,78.82],[26.68,78.12],[27.22,77.88],[27.85,77.22],[28.42,77.38],[28.85,77.20],[29.22,77.22],[29.88,77.82]]
    },
    {
      code: 'BR', name: 'Bihar', zone: 'East', capital: 'Patna', label: [25.72, 85.72], fill: '#f7f1e3',
      poly: [[27.42,83.88],[27.32,85.22],[26.62,87.02],[26.42,88.12],[25.42,87.82],[24.62,86.82],[24.42,85.22],[24.42,83.62],[25.12,83.62],[25.72,84.62],[26.68,84.42],[27.42,83.88]]
    },
    {
      code: 'SK', name: 'Sikkim', zone: 'East', capital: 'Gangtok', label: [27.55, 88.52], fill: '#ede5d2',
      poly: [[28.12,88.12],[28.02,88.88],[27.12,88.88],[27.12,88.12],[28.12,88.12]]
    },
    {
      code: 'WB', name: 'West Bengal', zone: 'East', capital: 'Kolkata', label: [23.38, 87.78], fill: '#f2ead9',
      poly: [[27.12,88.12],[27.12,88.88],[26.72,89.82],[26.12,89.82],[25.92,88.92],[25.22,88.92],[24.42,88.62],[23.52,88.82],[22.62,89.02],[21.62,88.62],[21.58,87.52],[22.12,86.82],[23.22,86.02],[24.02,86.92],[24.62,86.82],[25.42,87.82],[26.42,88.12],[27.12,88.12]]
    },
    {
      code: 'JH', name: 'Jharkhand', zone: 'East', capital: 'Ranchi', label: [23.58, 85.42], fill: '#f8f2e4',
      poly: [[24.42,83.62],[24.42,85.22],[24.62,86.82],[24.02,86.92],[23.22,86.02],[22.12,86.82],[22.02,85.62],[22.32,84.22],[23.32,83.52],[24.22,83.42],[24.42,83.62]]
    },
    {
      code: 'GJ', name: 'Gujarat', zone: 'West', capital: 'Gandhinagar', label: [22.65, 71.58], fill: '#f6eedc',
      poly: [[24.68,71.12],[24.38,72.52],[23.55,73.68],[23.18,74.38],[22.02,74.42],[21.22,73.92],[20.22,73.12],[20.32,72.82],[21.42,72.72],[22.32,72.52],[21.62,72.12],[20.72,70.92],[21.58,69.62],[22.42,68.98],[22.92,70.22],[22.82,69.42],[23.62,68.22],[24.22,69.52],[24.68,71.12]]
    },
    {
      code: 'DN', name: 'Dadra and Nagar Haveli and Daman and Diu', zone: 'West', capital: 'Daman', label: [20.28, 72.98], fill: '#e8dec5',
      poly: [[20.42,72.82],[20.42,73.15],[20.12,73.15],[20.12,72.82],[20.42,72.82]]
    },
    {
      code: 'MP', name: 'Madhya Pradesh', zone: 'East', capital: 'Bhopal', label: [23.42, 78.22], fill: '#f4efe2',
      poly: [[26.68,78.12],[26.02,78.82],[25.28,78.42],[24.72,79.42],[25.12,80.88],[24.78,82.22],[23.98,82.72],[22.62,81.82],[21.72,80.92],[21.42,79.02],[21.32,76.52],[21.52,74.82],[22.02,74.42],[23.18,74.38],[24.18,75.88],[24.65,76.78],[25.25,76.85],[25.88,77.15],[26.68,78.12]]
    },
    {
      code: 'CG', name: 'Chhattisgarh', zone: 'East', capital: 'Raipur', label: [21.32, 81.92], fill: '#efe8d7',
      poly: [[23.98,82.72],[24.22,83.42],[23.32,83.52],[22.32,84.22],[21.42,83.52],[20.32,82.62],[19.02,82.22],[17.82,81.42],[18.62,80.32],[20.12,80.42],[21.72,80.92],[22.62,81.82],[23.98,82.72]]
    },
    {
      code: 'OD', name: 'Odisha', zone: 'East', capital: 'Bhubaneswar', label: [20.48, 84.52], fill: '#f6f0e0',
      poly: [[22.12,86.82],[21.58,87.52],[20.72,87.02],[19.82,85.92],[19.02,84.82],[18.22,83.92],[18.02,82.62],[17.82,81.42],[19.02,82.22],[20.32,82.62],[21.42,83.52],[22.32,84.22],[22.02,85.62],[22.12,86.82]]
    },
    {
      code: 'MH', name: 'Maharashtra', zone: 'West', capital: 'Mumbai', label: [19.32, 75.72], fill: '#f8f2e4',
      poly: [[21.52,74.82],[21.32,76.52],[21.42,79.02],[21.72,80.92],[20.12,80.42],[18.62,80.32],[18.82,79.42],[19.52,78.02],[18.72,77.62],[17.72,77.12],[17.12,75.62],[16.02,74.22],[15.72,73.72],[17.22,73.18],[18.88,72.82],[20.22,72.82],[20.22,73.12],[21.22,73.92],[21.52,74.82]]
    },
    {
      code: 'GA', name: 'Goa', zone: 'West', capital: 'Panaji', label: [15.42, 74.02], fill: '#e9dfc9',
      poly: [[15.72,73.72],[15.72,74.32],[14.92,74.22],[15.02,73.92],[15.72,73.72]]
    },
    {
      code: 'TS', name: 'Telangana', zone: 'South', capital: 'Hyderabad', label: [17.85, 79.12], fill: '#f2ead9',
      poly: [[19.52,78.02],[18.82,79.42],[18.62,80.32],[17.82,81.42],[17.12,80.92],[16.62,79.72],[15.92,78.12],[16.32,77.42],[17.72,77.12],[18.72,77.62],[19.52,78.02]]
    },
    {
      code: 'AP', name: 'Andhra Pradesh', zone: 'South', capital: 'Amaravati', label: [15.52, 79.48], fill: '#f6efe0',
      poly: [[19.02,84.82],[18.22,83.92],[17.72,83.32],[16.62,82.32],[15.82,80.92],[14.42,80.22],[13.52,80.22],[12.72,78.62],[13.82,77.22],[15.12,76.92],[15.92,78.12],[16.62,79.72],[17.12,80.92],[17.82,81.42],[18.02,82.62],[18.22,83.92],[19.02,84.82]]
    },
    {
      code: 'KA', name: 'Karnataka', zone: 'South', capital: 'Bengaluru', label: [14.72, 75.82], fill: '#f4ecdc',
      poly: [[17.72,77.12],[16.32,77.42],[15.92,78.12],[15.12,76.92],[13.82,77.22],[12.72,78.62],[12.02,77.62],[11.72,76.52],[12.52,75.12],[12.82,74.82],[14.92,74.12],[15.72,74.32],[16.02,74.22],[17.12,75.62],[17.72,77.12]]
    },
    {
      code: 'TN', name: 'Tamil Nadu', zone: 'South', capital: 'Chennai', label: [11.02, 78.62], fill: '#f7f0df',
      poly: [[13.52,80.22],[13.12,80.32],[12.02,79.92],[10.32,79.92],[9.22,79.22],[8.08,77.54],[8.42,77.22],[9.52,77.32],[10.32,77.12],[11.02,76.72],[11.72,76.52],[12.02,77.62],[12.72,78.62],[13.52,80.22]]
    },
    {
      code: 'KL', name: 'Kerala', zone: 'South', capital: 'Thiruvananthapuram', label: [10.42, 76.42], fill: '#efe8d5',
      poly: [[12.82,74.82],[12.52,75.12],[11.72,76.52],[11.02,76.72],[10.32,77.12],[9.52,77.32],[8.42,77.22],[8.22,77.12],[9.52,76.32],[10.92,75.92],[12.12,75.12],[12.82,74.82]]
    },
    {
      code: 'PY', name: 'Pondicherry', zone: 'South', capital: 'Puducherry', label: [11.94, 79.82], fill: '#e9dfc9',
      poly: [[12.02,79.75],[12.02,79.86],[11.88,79.86],[11.88,79.75],[12.02,79.75]]
    },
    {
      code: 'AS', name: 'Assam', zone: 'East', capital: 'Dispur', label: [26.32, 92.92], fill: '#f5eedd',
      poly: [[26.72,89.82],[26.92,92.12],[27.62,94.62],[27.92,95.92],[27.22,95.52],[26.62,94.32],[25.92,93.72],[25.12,93.22],[24.42,92.72],[24.82,92.32],[25.52,92.92],[25.92,91.82],[26.02,90.02],[26.12,89.82],[26.72,89.82]]
    },
    {
      code: 'AR', name: 'Arunachal Pradesh', zone: 'East', capital: 'Itanagar', label: [28.12, 94.72], fill: '#efe8d7',
      poly: [[26.92,92.12],[27.82,91.72],[28.72,93.42],[29.32,95.42],[28.22,97.32],[27.12,96.62],[27.22,95.52],[27.92,95.92],[27.62,94.62],[26.92,92.12]]
    },
    {
      code: 'ML', name: 'Meghalaya', zone: 'East', capital: 'Shillong', label: [25.55, 91.32], fill: '#f2ead8',
      poly: [[26.02,90.02],[25.92,91.82],[25.52,92.92],[25.12,92.22],[25.22,90.12],[26.02,90.02]]
    },
    {
      code: 'NL', name: 'Nagaland', zone: 'East', capital: 'Kohima', label: [26.12, 94.52], fill: '#f7f1e2',
      poly: [[27.22,95.52],[26.62,95.12],[25.52,94.72],[25.62,93.62],[25.92,93.72],[26.62,94.32],[27.22,95.52]]
    },
    {
      code: 'MN', name: 'Manipur', zone: 'East', capital: 'Imphal', label: [24.75, 93.92], fill: '#efe7d5',
      poly: [[25.62,93.62],[25.52,94.72],[24.12,94.42],[23.92,93.32],[25.12,93.22],[25.62,93.62]]
    },
    {
      code: 'MZ', name: 'Mizoram', zone: 'East', capital: 'Aizawl', label: [23.32, 92.82], fill: '#f6f0e1',
      poly: [[24.42,92.72],[23.92,93.32],[22.02,93.12],[22.12,92.32],[23.72,92.32],[24.42,92.72]]
    },
    {
      code: 'TR', name: 'Tripura', zone: 'East', capital: 'Agartala', label: [23.75, 91.75], fill: '#f1e9d7',
      poly: [[24.42,92.32],[23.72,92.32],[22.92,91.52],[23.52,91.22],[24.32,91.62],[24.42,92.32]]
    },
    {
      code: 'AN', name: 'Andaman and Nicobar Islands', zone: 'South', capital: 'Port Blair', label: [11.65, 92.75], fill: '#f0e7d4',
      poly: [[13.5,92.8],[13.5,93.1],[11.4,92.8],[10.5,92.6],[11.5,92.5],[13.5,92.8]]
    },
    {
      code: 'LD', name: 'Lakshadweep', zone: 'South', capital: 'Kavaratti', label: [10.57, 72.64], fill: '#f0e7d4',
      poly: [[11.2,72.5],[11.2,72.9],[10.2,72.9],[10.2,72.5],[11.2,72.5]]
    }
  ];

  // Major Indian Rivers (soft blue ribbons for authentic cartographic realism!)
  const RIVERS = [
    { name: 'Yamuna', pts: [[30.45,77.60],[29.85,77.15],[29.15,77.12],[28.86,77.21],[28.74,77.23],[28.66,77.25],[28.61,77.26],[28.56,77.28],[28.51,77.32],[28.42,77.38],[27.50,77.68],[27.18,78.02],[26.78,79.02],[25.92,80.82],[25.43,81.88]] },
    { name: 'Ganga', pts: [[30.12,78.30],[29.38,78.05],[28.42,78.28],[27.38,79.62],[26.47,80.36],[25.43,81.88],[25.31,83.01],[25.62,85.15],[25.25,87.02],[24.65,87.95],[23.40,88.38],[22.57,88.33],[21.85,88.12]] },
    { name: 'Brahmaputra', pts: [[28.05,95.32],[27.48,94.90],[26.75,93.92],[26.62,92.80],[26.18,91.74],[26.12,90.62],[26.02,89.95]] },
    { name: 'Narmada', pts: [[22.68,81.75],[23.12,79.92],[22.75,77.72],[22.25,76.02],[21.75,73.02],[21.65,72.62]] },
    { name: 'Godavari', pts: [[19.98,73.78],[19.52,75.42],[18.92,77.82],[18.75,79.95],[17.68,80.92],[17.00,81.78],[16.65,82.28]] },
    { name: 'Krishna', pts: [[17.92,73.68],[16.85,74.58],[16.25,76.35],[16.05,78.92],[16.50,80.62],[15.85,80.95]] },
    { name: 'Kaveri', pts: [[12.38,75.52],[12.42,76.58],[11.82,77.82],[11.12,78.12],[10.82,78.68],[10.98,79.85]] },
    { name: 'Mahanadi', pts: [[20.52,81.95],[21.48,83.95],[20.48,85.88],[20.32,86.72]] },
    { name: 'Sabarmati', pts: [[24.12,72.85],[23.22,72.65],[23.02,72.57],[22.32,72.42]] },
    { name: 'Hindon', pts: [[28.95,77.46],[28.78,77.42],[28.68,77.41],[28.59,77.43],[28.48,77.46],[28.42,77.48]] },
    { name: 'Cooum & Adyar', pts: [[13.07,80.12],[13.07,80.22],[13.06,80.28],[13.01,80.27],[13.01,80.16]] }
  ];

  // Major Cities, State Capitals, District HQ & Metro Localities
  const CITIES = [
    // Delhi NCR (high-detail coverage matching reference screenshot!)
    [28.6139, 77.2090, 'New Delhi', 'New Delhi', 'Delhi', 1],
    [28.6519, 77.2315, 'Central Delhi', 'Central Delhi', 'Delhi', 2],
    [28.6863, 77.2218, 'Civil Lines', 'Central Delhi', 'Delhi', 3],
    [28.6731, 77.2896, 'Shahdara', 'Shahdara', 'Delhi', 2],
    [28.6279, 77.2948, 'East Delhi', 'East Delhi', 'Delhi', 2],
    [28.6450, 77.2520, 'Nazul', 'Central Delhi', 'Delhi', 3],
    [28.5733, 77.2325, 'Defence Colony', 'South East Delhi', 'Delhi', 3],
    [28.5355, 77.2588, 'Kalkaji', 'South East Delhi', 'Delhi', 3],
    [28.5308, 77.2882, 'Sarita Vihar', 'South East Delhi', 'Delhi', 3],
    [28.5245, 77.2066, 'Saket', 'South Delhi', 'Delhi', 3],
    [28.5244, 77.1855, 'Mehrauli', 'South Delhi', 'Delhi', 3],
    [28.5562, 77.1000, 'South West Delhi', 'South West Delhi', 'Delhi', 2],
    [28.6692, 77.4538, 'Ghaziabad', 'Ghaziabad', 'Uttar Pradesh', 2],
    [28.6800, 77.3400, 'Sahibabad', 'Ghaziabad', 'Uttar Pradesh', 3],
    [28.6410, 77.3720, 'Indirapuram', 'Ghaziabad', 'Uttar Pradesh', 3],
    [28.5355, 77.3910, 'Noida', 'Gautam Buddha Nagar', 'Uttar Pradesh', 2],
    [28.4744, 77.5040, 'Greater Noida', 'Gautam Buddha Nagar', 'Uttar Pradesh', 2],
    [28.5515, 77.5539, 'Dadri', 'Gautam Buddha Nagar', 'Uttar Pradesh', 3],
    [28.5450, 77.4520, 'Ecotech III', 'Gautam Buddha Nagar', 'Uttar Pradesh', 3],
    [28.5100, 77.4600, 'UPSIDC Site A', 'Gautam Buddha Nagar', 'Uttar Pradesh', 3],
    [28.6020, 77.6120, 'Salarpur Khadar', 'Gautam Buddha Nagar', 'Uttar Pradesh', 3],
    [28.4595, 77.0266, 'Gurugram', 'Gurugram', 'Haryana', 2],
    [28.4089, 77.3178, 'Faridabad', 'Faridabad', 'Haryana', 2],
    [28.7306, 77.7759, 'Hapur', 'Hapur', 'Uttar Pradesh', 3],
    [28.5940, 77.7850, 'Gulaothi', 'Bulandshahr', 'Uttar Pradesh', 3],

    // North India
    [30.7333, 76.7794, 'Chandigarh', 'Chandigarh', 'Chandigarh', 1],
    [30.9010, 75.8573, 'Ludhiana', 'Ludhiana', 'Punjab', 2],
    [31.6340, 74.8723, 'Amritsar', 'Amritsar', 'Punjab', 2],
    [31.3260, 75.5762, 'Jalandhar', 'Jalandhar', 'Punjab', 2],
    [30.3398, 76.3869, 'Patiala', 'Patiala', 'Punjab', 2],
    [30.2110, 74.9455, 'Bathinda', 'Bathinda', 'Punjab', 2],
    [32.7266, 74.8570, 'Jammu', 'Jammu', 'Jammu and Kashmir', 1],
    [34.0837, 74.7973, 'Srinagar', 'Srinagar', 'Jammu and Kashmir', 1],
    [34.1526, 77.5771, 'Leh', 'Leh', 'Ladakh', 1],
    [31.1048, 77.1734, 'Shimla', 'Shimla', 'Himachal Pradesh', 1],
    [30.3165, 78.0322, 'Dehradun', 'Dehradun', 'Uttarakhand', 1],
    [30.3752, 76.7821, 'Ambala', 'Ambala', 'Haryana', 2],
    [29.1492, 75.7217, 'Hisar', 'Hisar', 'Haryana', 2],
    [28.8955, 76.6066, 'Rohtak', 'Rohtak', 'Haryana', 2],
    [29.3909, 76.9635, 'Panipat', 'Panipat', 'Haryana', 2],
    [29.6857, 76.9905, 'Karnal', 'Karnal', 'Haryana', 2],
    [26.9124, 75.7873, 'Jaipur', 'Jaipur', 'Rajasthan', 1],
    [26.2389, 73.0243, 'Jodhpur', 'Jodhpur', 'Rajasthan', 2],
    [24.5854, 73.7125, 'Udaipur', 'Udaipur', 'Rajasthan', 2],
    [25.2138, 75.8648, 'Kota', 'Kota', 'Rajasthan', 2],
    [26.4499, 74.6399, 'Ajmer', 'Ajmer', 'Rajasthan', 2],
    [28.0229, 73.3119, 'Bikaner', 'Bikaner', 'Rajasthan', 2],

    // Uttar Pradesh & Bihar
    [26.8467, 80.9462, 'Lucknow', 'Lucknow', 'Uttar Pradesh', 1],
    [26.4499, 80.3319, 'Kanpur', 'Kanpur Nagar', 'Uttar Pradesh', 2],
    [27.1767, 78.0081, 'Agra', 'Agra', 'Uttar Pradesh', 2],
    [25.3176, 82.9739, 'Varanasi', 'Varanasi', 'Uttar Pradesh', 2],
    [25.4358, 81.8463, 'Prayagraj', 'Prayagraj', 'Uttar Pradesh', 2],
    [28.9845, 77.7064, 'Meerut', 'Meerut', 'Uttar Pradesh', 2],
    [28.8386, 78.7733, 'Moradabad', 'Moradabad', 'Uttar Pradesh', 2],
    [28.3670, 79.4304, 'Bareilly', 'Bareilly', 'Uttar Pradesh', 2],
    [26.7606, 83.3732, 'Gorakhpur', 'Gorakhpur', 'Uttar Pradesh', 2],
    [25.4484, 78.5685, 'Jhansi', 'Jhansi', 'Uttar Pradesh', 2],
    [25.5941, 85.1376, 'Patna', 'Patna', 'Bihar', 1],
    [24.7914, 85.0002, 'Gaya', 'Gaya', 'Bihar', 2],
    [26.1209, 85.3647, 'Muzaffarpur', 'Muzaffarpur', 'Bihar', 2],

    // West India
    [19.0760, 72.8777, 'Mumbai', 'Mumbai', 'Maharashtra', 1],
    [19.1136, 72.8697, 'Andheri', 'Mumbai Suburban', 'Maharashtra', 3],
    [19.0596, 72.8295, 'Bandra', 'Mumbai Suburban', 'Maharashtra', 3],
    [19.1874, 72.8484, 'Malad', 'Mumbai Suburban', 'Maharashtra', 3],
    [19.2183, 72.9781, 'Thane', 'Thane', 'Maharashtra', 2],
    [19.0330, 73.0297, 'Navi Mumbai', 'Thane', 'Maharashtra', 2],
    [19.2403, 73.1305, 'Kalyan', 'Thane', 'Maharashtra', 3],
    [18.5204, 73.8567, 'Pune', 'Pune', 'Maharashtra', 1],
    [18.6298, 73.7997, 'Pimpri-Chinchwad', 'Pune', 'Maharashtra', 3],
    [21.1458, 79.0882, 'Nagpur', 'Nagpur', 'Maharashtra', 2],
    [19.8762, 75.3433, 'Aurangabad', 'Aurangabad', 'Maharashtra', 2],
    [19.9975, 73.7898, 'Nashik', 'Nashik', 'Maharashtra', 2],
    [16.8524, 74.5815, 'Sangli', 'Sangli', 'Maharashtra', 2],
    [16.7050, 74.2433, 'Kolhapur', 'Kolhapur', 'Maharashtra', 2],
    [17.6599, 75.9064, 'Solapur', 'Solapur', 'Maharashtra', 2],
    [20.9374, 77.7796, 'Amravati', 'Amravati', 'Maharashtra', 2],
    [15.4909, 73.8278, 'Panaji', 'North Goa', 'Goa', 1],
    [15.2832, 73.9862, 'Margao', 'South Goa', 'Goa', 2],
    [23.0225, 72.5714, 'Ahmedabad', 'Ahmedabad', 'Gujarat', 1],
    [23.2156, 72.6369, 'Gandhinagar', 'Gandhinagar', 'Gujarat', 2],
    [22.3072, 73.1812, 'Vadodara', 'Vadodara', 'Gujarat', 2],
    [21.1702, 72.8311, 'Surat', 'Surat', 'Gujarat', 2],
    [22.3039, 70.8022, 'Rajkot', 'Rajkot', 'Gujarat', 2],
    [21.7645, 72.1519, 'Bhavnagar', 'Bhavnagar', 'Gujarat', 2],
    [22.4707, 70.0577, 'Jamnagar', 'Jamnagar', 'Gujarat', 2],

    // Central & East India
    [23.2599, 77.4126, 'Bhopal', 'Bhopal', 'Madhya Pradesh', 1],
    [22.7196, 75.8577, 'Indore', 'Indore', 'Madhya Pradesh', 1],
    [23.1765, 75.7885, 'Ujjain', 'Ujjain', 'Madhya Pradesh', 2],
    [26.2183, 78.1828, 'Gwalior', 'Gwalior', 'Madhya Pradesh', 2],
    [23.1815, 79.9864, 'Jabalpur', 'Jabalpur', 'Madhya Pradesh', 2],
    [23.8388, 78.7378, 'Sagar', 'Sagar', 'Madhya Pradesh', 2],
    [24.5362, 81.3037, 'Rewa', 'Rewa', 'Madhya Pradesh', 2],
    [24.6005, 80.8322, 'Satna', 'Satna', 'Madhya Pradesh', 2],
    [22.9676, 76.0534, 'Dewas', 'Dewas', 'Madhya Pradesh', 3],
    [23.3315, 75.0367, 'Ratlam', 'Ratlam', 'Madhya Pradesh', 2],
    [21.2514, 81.6296, 'Raipur', 'Raipur', 'Chhattisgarh', 1],
    [22.0797, 82.1409, 'Bilaspur', 'Bilaspur', 'Chhattisgarh', 2],
    [21.1904, 81.2849, 'Durg', 'Durg', 'Chhattisgarh', 2],
    [22.5726, 88.3639, 'Kolkata', 'Kolkata', 'West Bengal', 1],
    [22.5958, 88.2636, 'Howrah', 'Howrah', 'West Bengal', 2],
    [26.7271, 88.3953, 'Siliguri', 'Darjeeling', 'West Bengal', 2],
    [23.5204, 87.3119, 'Durgapur', 'Paschim Bardhaman', 'West Bengal', 2],
    [23.6739, 86.9524, 'Asansol', 'Paschim Bardhaman', 'West Bengal', 2],
    [23.3441, 85.3096, 'Ranchi', 'Ranchi', 'Jharkhand', 1],
    [22.8046, 86.2029, 'Jamshedpur', 'East Singhbhum', 'Jharkhand', 2],
    [20.2961, 85.8245, 'Bhubaneswar', 'Khordha', 'Odisha', 1],
    [20.4625, 85.8830, 'Cuttack', 'Cuttack', 'Odisha', 2],
    [26.1445, 91.7362, 'Guwahati', 'Kamrup Metropolitan', 'Assam', 1],
    [27.4728, 94.9120, 'Dibrugarh', 'Dibrugarh', 'Assam', 2],
    [24.8333, 92.7789, 'Silchar', 'Cachar', 'Assam', 2],
    [25.9091, 93.7266, 'Dimapur', 'Dimapur', 'Nagaland', 2],
    [25.6751, 94.1086, 'Kohima', 'Kohima', 'Nagaland', 1],
    [23.8315, 91.2868, 'Agartala', 'West Tripura', 'Tripura', 1],
    [25.5788, 91.8933, 'Shillong', 'East Khasi Hills', 'Meghalaya', 1],
    [24.8170, 93.9368, 'Imphal', 'Imphal West', 'Manipur', 1],
    [23.7271, 92.7176, 'Aizawl', 'Aizawl', 'Mizoram', 1],
    [27.0844, 93.6053, 'Itanagar', 'Papum Pare', 'Arunachal Pradesh', 1],
    [27.3389, 88.6065, 'Gangtok', 'East Sikkim', 'Sikkim', 1],

    // South India
    [13.0827, 80.2707, 'Chennai', 'Chennai', 'Tamil Nadu', 1],
    [13.1643, 80.3001, 'Tiruvottiyur', 'Chennai', 'Tamil Nadu', 3],
    [13.1245, 80.2780, 'Tondiarpet', 'Chennai', 'Tamil Nadu', 3],
    [13.0935, 80.2905, 'Parrys', 'Chennai', 'Tamil Nadu', 3],
    [13.0865, 80.2565, 'Purasaiwakkam', 'Chennai', 'Tamil Nadu', 3],
    [13.0850, 80.2101, 'Anna Nagar', 'Chennai', 'Tamil Nadu', 3],
    [13.0382, 80.1565, 'Porur', 'Chennai', 'Tamil Nadu', 3],
    [13.0318, 80.1817, 'Ramapuram', 'Chennai', 'Tamil Nadu', 3],
    [13.0418, 80.2341, 'T. Nagar', 'Chennai', 'Tamil Nadu', 3],
    [12.9815, 80.2180, 'Velachery', 'Chennai', 'Tamil Nadu', 3],
    [11.6643, 78.1460, 'Salem', 'Salem', 'Tamil Nadu', 2],
    [11.0168, 76.9558, 'Coimbatore', 'Coimbatore', 'Tamil Nadu', 2],
    [9.9252, 78.1198, 'Madurai', 'Madurai', 'Tamil Nadu', 2],
    [10.7905, 78.7047, 'Tiruchirappalli', 'Tiruchirappalli', 'Tamil Nadu', 2],
    [11.3410, 77.7172, 'Erode', 'Erode', 'Tamil Nadu', 2],
    [12.9165, 79.1325, 'Vellore', 'Vellore', 'Tamil Nadu', 2],
    [8.7139, 77.7567, 'Tirunelveli', 'Tirunelveli', 'Tamil Nadu', 2],
    [11.9416, 79.8083, 'Puducherry', 'Puducherry', 'Pondicherry', 1],
    [12.9716, 77.5946, 'Bengaluru', 'Bengaluru Urban', 'Karnataka', 1],
    [12.9352, 77.6245, 'Koramangala', 'Bengaluru Urban', 'Karnataka', 3],
    [12.9698, 77.7500, 'Whitefield', 'Bengaluru Urban', 'Karnataka', 3],
    [12.2958, 76.6394, 'Mysuru', 'Mysuru', 'Karnataka', 2],
    [15.3647, 75.1240, 'Hubballi', 'Dharwad', 'Karnataka', 2],
    [12.9141, 74.8560, 'Mangaluru', 'Dakshina Kannada', 'Karnataka', 2],
    [15.8497, 74.4977, 'Belagavi', 'Belagavi', 'Karnataka', 2],
    [17.3850, 78.4867, 'Hyderabad', 'Hyderabad', 'Telangana', 1],
    [17.4399, 78.4983, 'Secunderabad', 'Hyderabad', 'Telangana', 3],
    [17.4483, 78.3915, 'Madhapur', 'Hyderabad', 'Telangana', 3],
    [17.9689, 79.5941, 'Warangal', 'Warangal', 'Telangana', 2],
    [17.6868, 83.2185, 'Visakhapatnam', 'Visakhapatnam', 'Andhra Pradesh', 1],
    [16.5062, 80.6480, 'Vijayawada', 'NTR', 'Andhra Pradesh', 2],
    [16.3067, 80.4365, 'Guntur', 'Guntur', 'Andhra Pradesh', 2],
    [13.6288, 79.4192, 'Tirupati', 'Tirupati', 'Andhra Pradesh', 2],
    [14.4426, 79.9865, 'Nellore', 'SPSR Nellore', 'Andhra Pradesh', 2],
    [9.9312, 76.2673, 'Kochi', 'Ernakulam', 'Kerala', 1],
    [11.2588, 75.7804, 'Kozhikode', 'Kozhikode', 'Kerala', 2],
    [8.8932, 76.6141, 'Kollam', 'Kollam', 'Kerala', 2],
    [8.5241, 76.9366, 'Thiruvananthapuram', 'Thiruvananthapuram', 'Kerala', 1],
    [10.5276, 76.2144, 'Thrissur', 'Thrissur', 'Kerala', 2],
    [11.8745, 75.3704, 'Kannur', 'Kannur', 'Kerala', 2],
    [11.6234, 92.7265, 'Port Blair', 'South Andaman', 'Andaman and Nicobar Islands', 1]
  ];

  // National Highway Corridors
  const HIGHWAYS = [
    { name: 'NH44', pts: [[34.08,74.80],[32.73,74.86],[31.33,75.58],[30.90,75.86],[30.38,76.78],[29.39,76.96],[28.74,77.15],[28.61,77.21],[28.41,77.31],[27.18,78.01],[26.22,78.18],[25.45,78.57],[23.84,78.74],[21.15,79.09],[17.39,78.49],[14.68,77.60],[12.97,77.59],[11.66,78.15],[9.93,78.12],[8.09,77.54]] },
    { name: 'NH48', pts: [[28.61,77.21],[28.46,77.03],[26.91,75.79],[26.45,74.64],[24.59,73.71],[23.02,72.57],[22.31,73.18],[21.17,72.83],[19.08,72.88],[18.52,73.86],[16.71,74.24],[15.85,74.50],[15.36,75.12],[12.97,77.59],[12.92,79.13],[13.08,80.27]] },
    { name: 'NH19', pts: [[28.61,77.21],[28.53,77.29],[28.41,77.32],[27.18,78.01],[26.45,80.33],[25.44,81.85],[25.32,82.97],[24.79,85.00],[23.67,86.95],[22.57,88.36]] },
    { name: 'NH16', pts: [[22.57,88.36],[20.46,85.88],[20.30,85.82],[17.69,83.22],[16.51,80.65],[14.44,79.99],[13.16,80.28],[13.08,80.27]] },
    { name: 'NH27', pts: [[22.30,70.80],[23.02,72.57],[24.59,73.71],[25.21,75.86],[25.45,78.57],[26.85,80.95],[26.76,83.37],[26.12,85.36],[26.73,88.40],[26.14,91.74],[24.83,92.78]] },
    { name: 'NH9', pts: [[28.90,76.61],[28.65,77.20],[28.63,77.29],[28.64,77.37],[28.66,77.45],[28.69,77.57],[28.73,77.78],[28.84,78.77],[28.37,79.43]] },
    { name: 'NH52', pts: [[30.73,76.78],[29.15,75.72],[26.91,75.79],[25.21,75.86],[23.18,75.79],[22.72,75.86],[19.88,75.34],[17.66,75.91],[15.36,75.12]] },
    { name: 'NH53', pts: [[21.17,72.83],[21.00,75.56],[20.94,77.78],[21.15,79.09],[21.25,81.63],[21.47,83.97],[22.57,88.36]] },
    { name: 'NH66', pts: [[19.03,73.03],[15.49,73.83],[12.91,74.86],[11.26,75.78],[9.93,76.27],[8.89,76.61],[8.52,76.94],[8.09,77.54]] },
    { name: 'EPE', pts: [[28.95,77.12],[28.82,77.45],[28.71,77.58],[28.56,77.61],[28.36,77.52],[28.18,77.31]] },
    { name: 'NH30', pts: [[28.37,79.43],[26.85,80.95],[25.44,81.85],[24.54,81.30],[23.18,79.99],[21.25,81.63],[17.69,83.22]] },
    { name: 'NH46', pts: [[26.22,78.18],[24.65,77.32],[23.26,77.41],[22.72,75.86]] },
    { name: 'NH65', pts: [[18.52,73.86],[17.66,75.91],[17.39,78.49],[16.51,80.65]] },
    { name: 'NH2', pts: [[27.47,94.91],[25.91,93.73],[25.68,94.11],[24.82,93.94],[23.73,92.72]] }
  ];

  // Metro & Regional Arterial Roads (visible when zoomed into city/district level!)
  const ARTERIALS = [
    // Delhi NCR arterials (GT Rd, Ring Rd, Noida-G.Noida Expy, Dadri Link, DND)
    { name: 'GT Road', pts: [[28.67,77.26],[28.68,77.34],[28.67,77.43],[28.63,77.48],[28.55,77.55],[28.45,77.66]] },
    { name: 'Delhi Ring Rd', pts: [[28.70,77.21],[28.65,77.25],[28.57,77.25],[28.56,77.17],[28.63,77.13],[28.70,77.17],[28.70,77.21]] },
    { name: 'Noida Expy', pts: [[28.57,77.31],[28.53,77.36],[28.48,77.44],[28.46,77.51]] },
    { name: 'Noida-Dadri Rd', pts: [[28.61,77.35],[28.58,77.41],[28.56,77.49],[28.55,77.56]] },
    { name: 'Mehrauli-Badarpur', pts: [[28.52,77.18],[28.51,77.25],[28.50,77.31]] },
    // Chennai arterials (T.H. Rd, Anna Salai, Poonamallee High Rd, OMR, Inner Ring)
    { name: 'T.H. Road', pts: [[13.09,80.29],[13.12,80.28],[13.16,80.30],[13.20,80.31]] },
    { name: 'Anna Salai', pts: [[13.08,80.28],[13.05,80.25],[13.01,80.21],[12.97,80.15]] },
    { name: 'Poonamallee Rd', pts: [[13.08,80.28],[13.08,80.23],[13.07,80.17],[13.05,80.11]] },
    { name: 'OMR', pts: [[13.00,80.25],[12.95,80.24],[12.88,80.23],[12.82,80.22]] },
    // Mumbai arterials (WEH, EEH, Sion-Panvel)
    { name: 'Western Express', pts: [[19.26,72.86],[19.18,72.86],[19.11,72.86],[19.05,72.85]] },
    { name: 'Eastern Express', pts: [[19.22,72.97],[19.15,72.94],[19.09,72.91],[19.04,72.87]] },
    { name: 'Sion-Panvel', pts: [[19.05,72.89],[19.05,72.96],[19.04,73.03],[19.00,73.11]] },
    // Bengaluru ORR & arterials
    { name: 'Bengaluru ORR', pts: [[13.04,77.60],[13.01,77.68],[12.92,77.67],[12.91,77.58],[12.97,77.52],[13.03,77.55],[13.04,77.60]] },
    // Hyderabad ORR
    { name: 'Hyderabad ORR', pts: [[17.55,78.48],[17.46,78.62],[17.28,78.55],[17.26,78.38],[17.42,78.32],[17.53,78.38],[17.55,78.48]] },
    // Kolkata EM Bypass
    { name: 'EM Bypass', pts: [[22.61,88.40],[22.55,88.40],[22.49,88.39],[22.46,88.38]] }
  ];

  return { BOUNDS, STATES, RIVERS, CITIES, HIGHWAYS, ARTERIALS };
})();
