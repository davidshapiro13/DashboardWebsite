import {dailyPick, factGenres, type FactGenre} from './learning';

// Curated, evergreen facts with direct Wikipedia references.
// A future authenticated daily feed can replace this local selection.
const facts = [
 {genre:'Science & invention',title:'Hollywood’s inventive movie star',body:'Actor Hedy Lamarr and composer George Antheil patented a frequency-hopping radio system in 1942. Her work was later recognized for its contribution to spread-spectrum communications.',article:'Hedy_Lamarr'},
 {genre:'Science & invention',title:'A computer from ancient Greece',body:'The Antikythera mechanism used a system of gears to calculate astronomical cycles, including eclipses, more than 2,000 years ago.',article:'Antikythera_mechanism'},
 {genre:'Nature & animals',title:'A jellyfish that can turn back its clock',body:'Turritopsis dohrnii can return from its adult stage to an immature polyp stage. That remarkable ability does not mean it is immune to predators or disease.',article:'Turritopsis_dohrnii'},
 {genre:'Geography & places',title:'An ocean point far from everything',body:'Point Nemo in the South Pacific lies roughly 2,688 kilometers from the nearest land. At certain times, astronauts in orbit are nearer to it than people on land.',article:'Pole_of_inaccessibility#Oceanic_pole_of_inaccessibility'},
 {genre:'Nature & animals',title:'A forest that is one clone',body:'Pando in Utah looks like a forest, but its many quaking aspen stems are genetically identical members of a single clone covering about 108 acres.',article:'Pando_(tree)'},
 {genre:'Science & invention',title:'A message sent into deep space',body:'The two Voyager spacecraft carry records that include spoken greetings in 55 languages, along with examples of sounds and images from Earth.',article:'Voyager_Golden_Record'},
 {genre:'Nature & animals',title:'The animal that smells like popcorn',body:'A binturong has a scent often compared to popcorn because its urine contains 2-acetyl-1-pyrroline, a compound also associated with the smell of cooked popcorn.',article:'Binturong'},
 {genre:'History & culture',title:'A library built from clay',body:'The ancient Assyrian royal library of Ashurbanipal survives in more than 30,000 clay tablets and fragments, including copies of the Epic of Gilgamesh.',article:'Library_of_Ashurbanipal'},
 {genre:'Geography & places',title:'The Arctic’s backup for crop diversity',body:'The Svalbard Global Seed Vault holds duplicate seed samples from institutions around the world so that lost collections can potentially be restored.',article:'Svalbard_Global_Seed_Vault'},
 {genre:'Geography & places',title:'Nature’s almost-spherical boulders',body:'The Moeraki Boulders on New Zealand’s South Island were formed as minerals accumulated in sediment and were later exposed by erosion along the coast.',article:'Moeraki_Boulders'},
 {genre:'Nature & animals',title:'A mammal the weight of a paperclip',body:'The Etruscan shrew averages around 1.8 grams and is the lightest known living mammal by body mass.',article:'Etruscan_shrew'},
 {genre:'History & culture',title:'A surprisingly unsuccessful bird campaign',body:'In 1932, the Australian Army participated in a wildlife-control operation to protect crops from emus. The effort had little effect on the overall emu population.',article:'Emu_War'},
 {genre:'History & culture',title:'Boston once flooded with molasses',body:'In 1919, a giant molasses storage tank ruptured in the North End, releasing millions of gallons into the streets. The disaster became a landmark in Boston history.',article:'Great_Molasses_Flood'},
 {genre:'Nature & animals',title:'Squares in the animal kingdom',body:'Wombats produce cube-shaped droppings. Researchers found that varying elasticity in their intestines helps shape the cubes as the material dries.',article:'Wombat_feces'}
] as const;

export function dailyFact(date:string,genres:readonly FactGenre[]=factGenres){
 const pool=facts.filter(f=>genres.includes(f.genre));
 if(!pool.length)return null;
 const fact=dailyPick(pool,date);
 return {...fact,url:'https://en.wikipedia.org/wiki/'+fact.article};
}
