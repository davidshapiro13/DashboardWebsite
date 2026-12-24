// Evergreen suggestions, not live-verified listings. Calendar-based rotation keeps the
// dashboard useful offline and can later be replaced by an authenticated daily feed.
type Suggestion = {title:string;description:string;url?:string};
const marketing:Suggestion[]=[
 {title:'Pitch a local bookstore event',description:'Contact one independent bookstore about a comic signing or a short drawing workshop for The Old College Try.'},
 {title:'Turn a film into a festival pitch',description:'Choose one short film and create a one-paragraph pitch with a still, runtime and screening link. Send it to one relevant film program.'},
 {title:'Share a comic with campus media',description:'Send a college-themed strip to a student newspaper and ask whether they would consider a guest comic or short interview.'},
 {title:'Make a 30-second portfolio sampler',description:'Choose three strong shots from your films and travel videos. Put together a short reel that links back to your portfolio.'},
 {title:'Offer a library author visit',description:'Pitch a local library on a children’s book reading and simple drawing activity featuring Kylo Kangaroo.'},
 {title:'Find a podcast guest opportunity',description:'Identify one small filmmaking, cartooning or solo travel podcast. Send a specific pitch about a story you can tell.'},
 {title:'Build a one-page press kit',description:'Collect a bio, headshot, book covers, reel and contact details in a shareable page. Send it with your next outreach email.'},
 {title:'Contact a film club',description:'Offer a local college film club a screening and informal Q&A about making your independent work.'},
 {title:'Give a past post a second life',description:'Pick an overlooked street interview or travel clip, add a clear hook and publish it with a link to the full work.'},
 {title:'Seek a bookstore partnership',description:'Ask a bookstore or comic shop if they would consider stocking a small number of signed copies on consignment.'},
 {title:'Pitch a community TV segment',description:'Offer a local public-access station one of your finished travel or community documentary pieces.'},
 {title:'Connect with a hostel',description:'Send a hostel a short example of your travel videography and propose a small promotional film collaboration.'},
 {title:'Ask a creator for a collaboration',description:'Find one cartoonist or filmmaker whose audience genuinely overlaps yours, and propose a short, mutually useful project.'},
 {title:'Give your portfolio a clear next step',description:'Review your hire page and make sure a visitor can immediately contact you, watch a sample or find your books.'},
 {title:'Create a behind-the-scenes post',description:'Share one specific creative choice from a film or book and invite people to see the finished work.'},
 {title:'Pitch a local newsletter',description:'Find a neighborhood or campus newsletter and send a short story angle about your creative work rather than a generic advertisement.'}
];
const travel:Suggestion[]=[
 {title:'Find a hostel work exchange',description:'Explore hostel roles that exchange a few hours of help for accommodation. Ask whether filming or social media skills would be useful.',url:'https://www.workaway.info/'},
 {title:'Try a farm stay',description:'Explore hosts offering hands-on farm or garden experiences. Compare lodging, meals, expected hours and membership fees.',url:'https://wwoof.net/'},
 {title:'Explore a public lands volunteer placement',description:'Look for conservation, visitor center or historic-site projects and check their accommodation arrangements before applying.',url:'https://www.volunteer.gov/'},
 {title:'Look for an island conservation project',description:'Explore volunteer opportunities with wildlife or habitat organizations on islands. Prioritize transparent costs and locally led projects.'},
 {title:'Find a creative residency',description:'Search for filmmaker, writer or cartoonist residencies that offer subsidized accommodation or a stipend.',url:'https://www.artistcommunities.org/'},
 {title:'Explore a housesitting trip',description:'Compare house and pet sitting arrangements in a destination you would like to visit. Check membership and transport costs first.',url:'https://www.trustedhousesitters.com/'},
 {title:'Explore an international volunteer exchange',description:'Look for community-based exchanges aligned with your skills, and verify requirements, fees and legal work permissions.',url:'https://www.worldpackers.com/'},
 {title:'Investigate trail stewardship',description:'Look for volunteer trail maintenance weekends or longer placements. Ask whether camping equipment and meals are included.',url:'https://americanhiking.org/'},
 {title:'Consider a small-town documentary trip',description:'Pick a town reachable by inexpensive transport and contact a local historical society about an interview or short documentary project.'},
 {title:'Explore heritage restoration volunteering',description:'Look into preservation projects at historic buildings, museums or heritage railways. Ask whether visiting volunteers can join for a short stay.'},
 {title:'Find a language exchange homestay',description:'Look for a hosted cultural or language exchange where you can contribute conversational English or creative skills. Verify terms and costs.'},
 {title:'Explore a festival volunteer trip',description:'Choose a film or arts festival in a place you want to explore. Ask whether volunteers receive lodging, passes or meal support.'},
 {title:'Look for a cabin or lodge exchange',description:'Search for a small, independently run lodge in a scenic place and inquire about seasonal hospitality or media help.'},
 {title:'Investigate a community science trip',description:'Explore research or conservation organizations that welcome short-term volunteers; check costs, training and safety requirements.'},
 {title:'Explore a hostel media collaboration',description:'Contact a hostel in a destination you have never visited with a sample of your videos and propose a short, clearly scoped exchange.'},
 {title:'Explore a cultural immersion stay',description:'Find locally run homestays or volunteer exchanges where you can learn a practical skill and participate in everyday community life.',url:'https://www.workaway.info/'}
];
export function dailyIdeas(date:string){
 const day=Math.floor(Date.parse(date+'T00:00:00Z')/86400000);
 const pick=(category:'marketing'|'travel',list:Suggestion[])=>({...list[((day%list.length)+list.length)%list.length],id:'daily-'+category+'-'+date,category,status:'new' as const});
 return [pick('marketing',marketing),pick('travel',travel)];
}
